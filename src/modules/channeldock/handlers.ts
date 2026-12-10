import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { batchInventoryItemLevelsWorkflow, createOrderFulfillmentWorkflow, createOrderShipmentWorkflow } from "@medusajs/medusa/core-flows"
import { readChannelDockConfig } from "./config"
import { MAILS_ENABLED } from "../../lib/mail-config"
import { META_CD_ORDER_ID, META_CD_SHIPMENTS, assignAlertData, cancelOrder, computeFreeStock, decideShipment, planStockLevels, stockPlanBlockReason, syncOrder, type MedusaOrderLike } from "./logic"
import type { CdShipmentEvent, ChannelDockClient } from "./types"

// Koppelt de pure logica aan Medusa (query, order-module, workflows, locking).
// De client wordt meegegeven: in productie de HTTP-client, in tests een mock.

const ORDER_FIELDS = [
  "id", "display_id", "email", "currency_code", "created_at", "status", "metadata", "shipping_total", "total",
  "shipping_address.*", "billing_address.*",
  "items.id", "items.title", "items.product_title", "items.variant_sku", "items.variant_barcode", "items.quantity", "items.unit_price",
  "items.variant.weight", "items.detail.quantity", "items.detail.fulfilled_quantity",
  "payment_collections.status",
]

async function loadOrder(container: MedusaContainer, id: string): Promise<MedusaOrderLike & { items: any[] }> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [o] } = await query.graph({ entity: "order", fields: ORDER_FIELDS, filters: { id } })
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

/** Tracking van ChannelDock → fulfilment + zending in Medusa (→ verzendmail via #7). Eén keer per zending-id. */
export async function handleShipment(container: MedusaContainer, ev: CdShipmentEvent) {
  return lockFn(container)(`channeldock:order:${ev.order_reference}`, async () => {
    const o = await loadOrder(container, ev.order_reference)
    const d = decideShipment(o, ev)
    if (d.action === "skip") return d
    const items = o.items
      .map((i: any) => ({ id: i.id, quantity: Number(i.quantity) - Number(i.detail?.fulfilled_quantity ?? 0) }))
      .filter((i) => i.quantity > 0)
    if (!items.length) {
      await mergeMetadata(container, o.id, { [META_CD_SHIPMENTS]: [...((o.metadata?.[META_CD_SHIPMENTS] as string[]) ?? []), ev.shipment_id] })
      return { action: "skip", reason: "already_processed" } as const
    }
    const labels = ev.tracking_number ? [{ tracking_number: ev.tracking_number, tracking_url: ev.tracking_url ?? "", label_url: "" }] : []
    const { result: fulfillment } = await createOrderFulfillmentWorkflow(container).run({
      input: { order_id: o.id, items, labels, no_notification: true },
    })
    await createOrderShipmentWorkflow(container).run({
      input: { order_id: o.id, fulfillment_id: (fulfillment as any).id, items, labels },
    })
    await mergeMetadata(container, o.id, { [META_CD_SHIPMENTS]: [...((o.metadata?.[META_CD_SHIPMENTS] as string[]) ?? []), ev.shipment_id] })
    return { action: "created", fulfillment_id: (fulfillment as any).id } as const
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
