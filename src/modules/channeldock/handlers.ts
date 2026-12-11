import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { batchInventoryItemLevelsWorkflow, createOrderFulfillmentWorkflow, createOrderShipmentWorkflow } from "@medusajs/medusa/core-flows"
import { readChannelDockConfig } from "./config"
import { MAILS_ENABLED } from "../../lib/mail-config"
import { sendShipmentMail } from "../../lib/shipment-mail"
import { CD_ORDER_FIELDS, META_CD_ORDER_ID, META_CD_SHIPMENTS, assignAlertData, cancelOrder, computeFreeStock, decideShipment, pickTrackingTarget, planStockLevels, stockPlanBlockReason, syncOrder, type FulfillmentLike, type MedusaOrderLike } from "./logic"
import type { CdShipmentEvent, ChannelDockClient } from "./types"

// Koppelt de pure logica aan Medusa (query, order-module, workflows, locking).
// De client wordt meegegeven: in productie de HTTP-client, in tests een mock.

async function loadOrder(container: MedusaContainer, id: string): Promise<MedusaOrderLike & { items: any[] }> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [o] } = await query.graph({ entity: "order", fields: CD_ORDER_FIELDS, filters: { id } })
  if (!o) throw new Error(`Order ${id} niet gevonden`)
  // BigNumber-velden → gewone getallen; aantal staat bij orders in items.detail.quantity.
  const plain = JSON.parse(JSON.stringify(o))
  plain.items = (plain.items ?? []).map((i: any) => ({ ...i, quantity: Number(i.quantity ?? i.detail?.quantity ?? 0), variant_weight: i.variant?.weight ?? null }))
  const statuses: string[] = ((plain as any).payment_collections ?? []).map((p: any) => p?.status)
  const payment_status = statuses.find((s) => ["completed", "authorized", "partially_captured"].includes(s)) ?? statuses[0] ?? null
  return { ...plain, payment_status }
}

async function mergeMetadata(container: MedusaContainer, id: string, patch: Record<string, unknown>) {
  const orders = container.resolve(Modules.ORDER)
  const current = (await orders.retrieveOrder(id, { select: ["id", "metadata"] })).metadata ?? {}
  await orders.updateOrders([{ id, metadata: { ...current, ...patch } }])
}

function lockFn(container: MedusaContainer) {
  const locking = container.resolve(Modules.LOCKING)
  return <T>(key: string, fn: () => Promise<T>) => locking.execute(key, fn, { timeout: 30 })
}

export async function handleOrderPlaced(container: MedusaContainer, orderId: string, client: ChannelDockClient) {
  const r = await syncOrder(orderId, {
    client,
    withLock: lockFn(container),
    loadOrder: (id) => loadOrder(container, id),
    saveCdOrderId: (id, cd) => mergeMetadata(container, id, { [META_CD_ORDER_ID]: cd }),
  })
  if (r.action === "created") await sendAssignAlert(container, orderId, r)
  return r
}

/**
 * Fase 1 (besluit R 11-12): auto-assign staat UIT, R wijst elke webshoporder met de hand toe.
 * Daarom een interne mail per nieuw aangemaakte ChannelDock-order. Mislukt de mail, dan
 * gaat de order gewoon door (alleen een fout in de log). Eén mail per order (idempotency-key).
 */
async function sendAssignAlert(container: MedusaContainer, orderId: string, r: { cd_order_id: string; failed_eans?: string[] }) {
  const cfg = readChannelDockConfig()
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!cfg.assignAlert) return
  if (!MAILS_ENABLED) {
    logger.warn(`[channeldock] toewijsmail overgeslagen (RESEND_API_KEY ontbreekt) voor ${orderId}`)
    return
  }
  try {
    const o = await loadOrder(container, orderId)
    const adminUrl = process.env.MEDUSA_BACKEND_URL || "https://api.rcchoice.nl"
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: cfg.assignAlertTo,
      channel: "email",
      template: "channeldock-assign",
      trigger_type: "channeldock.order.created",
      resource_id: orderId,
      resource_type: "order",
      idempotency_key: `channeldock-assign-${orderId}`,
      data: assignAlertData(o, r, adminUrl, cfg.stockLocationName),
    })
  } catch (e: any) {
    logger.error(`[channeldock] toewijsmail voor ${orderId} mislukt: ${e?.message ?? e} (order staat wel in ChannelDock: ${r.cd_order_id})`)
  }
}

export async function handleOrderCanceled(container: MedusaContainer, orderId: string, client: ChannelDockClient) {
  const o = await loadOrder(container, orderId)
  return cancelOrder(o, client)
}

async function loadFulfillments(container: MedusaContainer, orderId: string): Promise<FulfillmentLike[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [o] } = await query.graph({
    entity: "order",
    fields: ["id", "fulfillments.id", "fulfillments.created_at", "fulfillments.shipped_at", "fulfillments.canceled_at", "fulfillments.labels.id", "fulfillments.labels.tracking_number"],
    filters: { id: orderId },
  })
  return JSON.parse(JSON.stringify((o as any)?.fulfillments ?? []))
}

/**
 * Tracking van ChannelDock → Medusa. Idempotent per ChannelDock-zending-id.
 * - Zonder trackingnummer (geen echt label): parkeren. Geen fulfilment, geen mail.
 * - Nog niet alles verzonden: fulfilment + zending met tracking (→ verzendmail via de subscriber).
 * - Alles al verzonden (RC-7, of een extra pakket): tracking aan de bestaande fulfilment hangen
 *   en dan pas de verzendmail met track & trace (eigen idempotency-key per zending).
 */
export async function handleShipment(
  container: MedusaContainer,
  ev: CdShipmentEvent,
  /** Alleen voor het herstelscript: zending opnieuw verwerken die al als verwerkt staat; mail aan/uit. */
  opts: { reprocess?: boolean; mail?: boolean } = {}
) {
  const mail = opts.mail ?? true
  return lockFn(container)(`channeldock:order:${ev.order_reference}`, async () => {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    const o = await loadOrder(container, ev.order_reference)
    const doneIds = (o.metadata?.[META_CD_SHIPMENTS] as string[] | undefined) ?? []
    const d = decideShipment(
      opts.reprocess ? { ...o, metadata: { ...o.metadata, [META_CD_SHIPMENTS]: doneIds.filter((x) => x !== ev.shipment_id) } } : o,
      ev
    )
    if (d.action === "skip") return d
    if (d.action === "park") {
      logger.warn(`[channeldock] zending ${ev.shipment_id} voor ${o.id} zonder trackingnummer (${ev.carrier ?? "onbekend"}): geparkeerd, geen fulfilment/mail`)
      return { action: "parked", reason: d.reason } as const
    }
    const markDone = () => mergeMetadata(container, o.id, { [META_CD_SHIPMENTS]: [...new Set([...doneIds, ev.shipment_id])] })
    const label = { tracking_number: ev.tracking_number!, tracking_url: ev.tracking_url ?? "", label_url: "" }
    const items = o.items
      .map((i: any) => ({ id: i.id, quantity: Number(i.quantity) - Number(i.detail?.fulfilled_quantity ?? 0) }))
      .filter((i) => i.quantity > 0)
    if (items.length && !mail) {
      // Herstelscript zonder mail: een nieuwe zending zou via de subscriber tóch mailen → niet doen.
      return { action: "skip", reason: "would_create_fulfillment" } as const
    }
    if (items.length) {
      const { result: fulfillment } = await createOrderFulfillmentWorkflow(container).run({
        input: { order_id: o.id, items, labels: [label], no_notification: true },
      })
      await createOrderShipmentWorkflow(container).run({
        input: { order_id: o.id, fulfillment_id: (fulfillment as any).id, items, labels: [label] },
      })
      await markDone()
      return { action: "created", fulfillment_id: (fulfillment as any).id } as const
    }
    // Alles al verzonden: tracking toevoegen aan een bestaande fulfilment.
    const target = pickTrackingTarget(await loadFulfillments(container, o.id), label.tracking_number)
    if (target.action === "skip") {
      await markDone()
      return target
    }
    if (!target.already_attached) {
      const fulfillments = container.resolve(Modules.FULFILLMENT)
      const current = await fulfillments.retrieveFulfillment(target.fulfillment_id, { relations: ["labels"] })
      // Medusa vervangt de hele labellijst: bestaande labels (alleen id) meesturen, anders worden ze verwijderd.
      await fulfillments.updateFulfillment(target.fulfillment_id, {
        labels: [...((current as any).labels ?? []).map((l: any) => ({ id: l.id })), label],
      })
    }
    let mailed = false
    if (target.shipped && !mail) {
      logger.info(`[channeldock] tracking aan ${target.fulfillment_id} gehangen; verzendmail bewust niet verstuurd`)
    } else if (target.shipped) {
      mailed = await sendShipmentMail(container, target.fulfillment_id, `shipment-tracking-${target.fulfillment_id}-${ev.shipment_id}`)
    } else {
      // Komt in onze flow niet voor (fulfilment en zending gaan samen). Niet zelf verzenden met een gok
      // over de artikelen: "Mark as shipped" in de admin stuurt daarna de mail met deze tracking.
      logger.warn(`[channeldock] tracking aan ${target.fulfillment_id} (${o.id}) gehangen, maar die is nog niet verzonden: markeer als verzonden in de admin`)
    }
    await markDone()
    return { action: "tracking_added", fulfillment_id: target.fulfillment_id, mailed } as const
  })
}

/** Voorraad uit ChannelDock (alleen vrij E-Freight) → webshopstand alleen VERLAGEN, nooit verhogen. */
export async function runStockSync(
  container: MedusaContainer,
  client: ChannelDockClient,
  opts: { cdLocation: string; medusaLocation: string; buffer: number; apply: boolean }
) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: locations } = await query.graph({ entity: "stock_location", fields: ["id", "name"], filters: { name: opts.medusaLocation } })
  const loc = locations[0]
  if (!loc) throw new Error(`Voorraadlocatie "${opts.medusaLocation}" bestaat niet (eerst scripts/voorraad-efreight.ts)`)
  const { data: levels } = await query.graph({
    entity: "inventory_level",
    fields: ["inventory_item_id", "stocked_quantity", "inventory_item.sku"],
    filters: { location_id: loc.id },
  })
  const medusa = (levels as any[])
    .filter((l) => l.inventory_item?.sku)
    .map((l) => ({ sku: l.inventory_item.sku, inventory_item_id: l.inventory_item_id, stocked_quantity: Number(l.stocked_quantity) }))
  if (!medusa.length) return { changes: [], missing: [], applied: false }
  const records = await client.getStock(medusa.map((m) => m.sku)) // faalt → exception, niets gewijzigd
  const free = computeFreeStock(records, opts.cdLocation, opts.buffer)
  const plan = planStockLevels(medusa, free)
  // Noodrem tegen storingen: niet massaal naar 0 zetten.
  const blocked = stockPlanBlockReason(plan.changes, medusa.filter((m) => m.stocked_quantity > 0).length)
  if (blocked) return { ...plan, applied: false, blocked }
  if (opts.apply && plan.changes.length) {
    await batchInventoryItemLevelsWorkflow(container).run({
      input: {
        create: [],
        update: plan.changes.map((c) => ({ inventory_item_id: c.inventory_item_id, location_id: loc.id, stocked_quantity: c.to })),
        delete: [],
      },
    })
  }
  return { ...plan, applied: opts.apply && plan.changes.length > 0 }
}
