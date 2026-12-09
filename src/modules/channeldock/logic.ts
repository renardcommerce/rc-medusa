import { createHmac, timingSafeEqual } from "crypto"
import type { CdAddress, CdOrderInput, CdShipmentEvent, CdStockRecord, ChannelDockClient } from "./types"

// Pure beslislogica voor de ChannelDock-koppeling. Geen Medusa-imports: alles via
// parameters, zodat het met mocks te testen is.

// ---------- Orders -------------------------------------------------------------

export type MedusaOrderLike = {
  id: string
  display_id?: number | string | null
  email?: string | null
  currency_code?: string | null
  created_at?: string | Date | null
  payment_status?: string | null
  status?: string | null
  metadata?: Record<string, unknown> | null
  shipping_total?: number | null
  total?: number | null
  shipping_address?: Partial<Record<keyof CdAddress, string | null>> | null
  billing_address?: Partial<Record<keyof CdAddress, string | null>> | null
  items?: {
    title?: string | null
    product_title?: string | null
    variant_sku?: string | null
    variant_barcode?: string | null
    quantity?: number | null
    unit_price?: number | null
    /** Gewicht in gram (uit afmetingen-import #11), optioneel. */
    variant_weight?: number | null
  }[] | null
}

export const META_CD_ORDER_ID = "channeldock_order_id"
export const META_CD_SHIPMENTS = "channeldock_shipment_ids"

/** Alleen betaalde orders gaan naar ChannelDock. */
export const PAID_STATUSES = ["captured", "completed", "authorized", "partially_captured"]

export function mapAddress(a: MedusaOrderLike["shipping_address"]): CdAddress {
  return {
    first_name: a?.first_name ?? "",
    last_name: a?.last_name ?? "",
    company: a?.company ?? null,
    address_1: a?.address_1 ?? "",
    address_2: a?.address_2 ?? null,
    postal_code: a?.postal_code ?? "",
    city: a?.city ?? "",
    country_code: (a?.country_code ?? "").toUpperCase(),
    phone: a?.phone ?? null,
  }
}

export function toCdOrder(o: MedusaOrderLike): CdOrderInput {
  const lines = (o.items ?? []).map((i) => {
    const sku = (i.variant_sku ?? "").trim()
    if (!sku) throw new Error(`Order ${o.id}: regel "${i.title ?? "?"}" heeft geen SKU/EAN`)
    const q = Number(i.quantity ?? 0)
    if (!Number.isInteger(q) || q <= 0) throw new Error(`Order ${o.id}: ongeldig aantal voor ${sku}`)
    return {
      sku,
      ean: (i.variant_barcode ?? sku).trim(),
      title: i.product_title ?? i.title ?? sku,
      quantity: q,
      unit_price: Number(i.unit_price ?? 0),
      weight_g: Number(i.variant_weight) > 0 ? Math.round(Number(i.variant_weight)) : null,
    }
  })
  if (!lines.length) throw new Error(`Order ${o.id}: geen regels`)
  const ship = mapAddress(o.shipping_address)
  if (!ship.address_1 || !ship.postal_code || !ship.country_code) throw new Error(`Order ${o.id}: verzendadres onvolledig`)
  return {
    reference: o.id,
    display_id: o.display_id ?? null,
    email: o.email ?? "",
    currency: (o.currency_code ?? "eur").toUpperCase(),
    created_at: new Date(o.created_at ?? Date.now()).toISOString(),
    shipping_address: ship,
    billing_address: o.billing_address ? mapAddress(o.billing_address) : ship,
    lines,
    shipping_total: Number(o.shipping_total ?? 0),
    total: Number(o.total ?? 0),
  }
}

export type SyncResult =
  | { action: "skipped"; reason: "not_paid" | "canceled" | "already_synced" }
  | { action: "linked_existing"; cd_order_id: string }
  | { action: "created"; cd_order_id: string }

export type SyncDeps = {
  client: ChannelDockClient
  /** Lees de actuele order opnieuw (binnen het slot), zodat een parallel event zijn werk ziet. */
  loadOrder: (id: string) => Promise<MedusaOrderLike>
  saveCdOrderId: (orderId: string, cdOrderId: string) => Promise<void>
  /** Slot per order (Medusa locking-module); in tests een simpele mutex. */
  withLock: <T>(key: string, fn: () => Promise<T>) => Promise<T>
}

/**
 * Precies één ChannelDock-order per Medusa-order:
 * 1. slot op de order (parallelle/herhaalde events wachten op elkaar);
 * 2. metadata al gevuld → niets doen;
 * 3. ChannelDock al een order met deze referentie (bv. na crash ná create maar vóór opslaan) → koppelen, niet opnieuw aanmaken;
 * 4. anders aanmaken en id opslaan.
 */
export async function syncOrder(orderId: string, deps: SyncDeps): Promise<SyncResult> {
  return deps.withLock(`channeldock:order:${orderId}`, async () => {
    const o = await deps.loadOrder(orderId)
    if (o.status === "canceled") return { action: "skipped", reason: "canceled" } as const
    if (!PAID_STATUSES.includes(o.payment_status ?? "")) return { action: "skipped", reason: "not_paid" } as const
    if (o.metadata?.[META_CD_ORDER_ID]) return { action: "skipped", reason: "already_synced" } as const

    const existing = await deps.client.findOrderByReference(o.id)
    if (existing) {
      await deps.saveCdOrderId(o.id, existing.id)
      return { action: "linked_existing", cd_order_id: existing.id } as const
    }
    const payload = toCdOrder(o)
    const created = await deps.client.createOrder(payload)
    await deps.saveCdOrderId(o.id, created.id)
    return { action: "created", cd_order_id: created.id } as const
  })
}

export type CancelResult =
  | { action: "skipped"; reason: "not_synced" | "already_shipped" | "not_found" }
  | { action: "canceled"; cd_order_id: string }

/** Annuleren in ChannelDock, maar nooit als er al verzonden is. */
export async function cancelOrder(
  o: Pick<MedusaOrderLike, "id" | "metadata">,
  client: ChannelDockClient
): Promise<CancelResult> {
  const cdId = o.metadata?.[META_CD_ORDER_ID] as string | undefined
  if (!cdId) return { action: "skipped", reason: "not_synced" }
  const cd = await client.getOrder(cdId)
  if (!cd) return { action: "skipped", reason: "not_found" }
  if (cd.shipped) return { action: "skipped", reason: "already_shipped" }
  await client.cancelOrder(cdId)
  return { action: "canceled", cd_order_id: cdId }
}

// ---------- Tracking (webhook) ------------------------------------------------

/**
 * Handtekening controleren: HMAC-SHA256 (hex) van de ruwe body met het webhook-secret.
 * ⚠️ Exacte methode van ChannelDock (header `X-Channeldock-Signature`) nog te verifiëren.
 */
export function verifySignature(rawBody: Buffer | string, signature: string | undefined | null, secret: string): boolean {
  if (!signature || !secret) return false
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex")
  const given = signature.trim().replace(/^sha256=/i, "").toLowerCase()
  const a = Buffer.from(expected, "utf8")
  const b = Buffer.from(given, "utf8")
  return a.length === b.length && timingSafeEqual(a, b)
}

const pick = (o: any, keys: string[]): string | null => {
  for (const k of keys) {
    const v = k.split(".").reduce((x, p) => (x == null ? undefined : x[p]), o)
    if (v != null && String(v).trim() !== "") return String(v).trim()
  }
  return null
}

/**
 * Webhook-payload → genormaliseerde zending. Tolerant voor veldnamen omdat de
 * ChannelDock-payload niet publiek gedocumenteerd is (⚠️ verifiëren met een echte test-webhook).
 */
export function parseShipmentEvent(body: any): CdShipmentEvent | null {
  const order_reference = pick(body, [
    "order.external_reference", "order.reference", "order.order_reference", "external_reference", "reference", "order_reference",
  ])
  const shipment_id = pick(body, ["shipment.id", "shipment_id", "id"])
  if (!order_reference || !order_reference.startsWith("order_") || !shipment_id) return null
  const url = pick(body, ["shipment.track_and_trace_url", "shipment.tracking_url", "track_and_trace_url", "tracking_url"])
  return {
    event_id: pick(body, ["event_id", "webhook_id", "event.id"]),
    order_reference,
    shipment_id,
    tracking_number: pick(body, ["shipment.track_and_trace", "shipment.tracking_number", "track_and_trace", "tracking_number", "tracking_code"]),
    tracking_url: url && /^https:\/\//i.test(url) ? url : null,
    carrier: pick(body, ["shipment.carrier", "carrier", "shipment.shipping_method"]),
  }
}

export type ShipmentDecision = { action: "skip"; reason: "already_processed" | "order_canceled" | "not_synced" } | { action: "create" }

/** Eén zending per ChannelDock-zending-id, ook als de webhook dubbel binnenkomt. */
export function decideShipment(
  o: Pick<MedusaOrderLike, "status" | "metadata">,
  ev: CdShipmentEvent
): ShipmentDecision {
  if (o.status === "canceled") return { action: "skip", reason: "order_canceled" }
  if (!o.metadata?.[META_CD_ORDER_ID]) return { action: "skip", reason: "not_synced" }
  const done = (o.metadata?.[META_CD_SHIPMENTS] as string[] | undefined) ?? []
  if (done.includes(ev.shipment_id)) return { action: "skip", reason: "already_processed" }
  return { action: "create" }
}

// ---------- Voorraad ---------------------------------------------------------

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")

/**
 * Vrije E-Freight-voorraad per SKU: alleen records van de E-Freight-locatie,
 * fysiek minus gereserveerd, minus buffer, nooit negatief.
 * LVB, onderweg en andere locaties tellen NOOIT mee.
 */
export function computeFreeStock(records: CdStockRecord[], locationName: string, buffer = 0): Map<string, number> {
  const out = new Map<string, number>()
  const loc = norm(locationName)
  for (const r of records) {
    if (norm(r.location) !== loc) continue
    const stock = Number(r.stock)
    const reserved = Number(r.reserved ?? 0)
    if (!Number.isFinite(stock) || !Number.isFinite(reserved)) continue
    const free = Math.max(0, Math.floor(stock) - Math.max(0, Math.floor(reserved)))
    out.set(r.sku, (out.get(r.sku) ?? 0) + free)
  }
  for (const [sku, n] of out) out.set(sku, Math.max(0, n - buffer))
  return out
}

export type StockPlanRow = { sku: string; inventory_item_id: string; from: number; to: number }

/**
 * Voorraadcorrectie plannen (absolute stand). Oververkoop-guard:
 * - SKU's die ChannelDock niet teruggeeft: NIET wijzigen (geen gok), wel melden;
 * - nieuwe stand = vrije ChannelDock-voorraad (Medusa trekt eigen reserveringen er nog vanaf:
 *   liever tijdelijk iets te weinig tonen dan oververkopen);
 * - alleen regels die echt veranderen.
 */
export function planStockLevels(
  medusa: { sku: string; inventory_item_id: string; stocked_quantity: number }[],
  free: Map<string, number>
): { changes: StockPlanRow[]; missing: string[] } {
  const changes: StockPlanRow[] = []
  const missing: string[] = []
  for (const m of medusa) {
    if (!free.has(m.sku)) {
      missing.push(m.sku)
      continue
    }
    const to = free.get(m.sku)!
    if (to !== m.stocked_quantity) changes.push({ sku: m.sku, inventory_item_id: m.inventory_item_id, from: m.stocked_quantity, to })
  }
  return { changes, missing }
}

/**
 * Noodrem: als één run een groot deel van de SKU's die nu op voorraad zijn
 * ineens naar 0 zet, is dat eerder een storing of half antwoord van
 * ChannelDock dan echte verkoop. Dan niets toepassen en melden.
 * Pas vanaf `minSkus` SKU's (bij weinig SKU's is 50% snel gehaald).
 */
export function stockPlanBlockReason(
  changes: StockPlanRow[],
  medusaInStock: number,
  opts: { maxZeroShare?: number; minSkus?: number } = {}
): string | null {
  const maxZeroShare = opts.maxZeroShare ?? 0.5
  const minSkus = opts.minSkus ?? 10
  if (medusaInStock < minSkus) return null
  const toZero = changes.filter((c) => c.from > 0 && c.to === 0).length
  if (toZero / medusaInStock > maxZeroShare) {
    return `${toZero} van ${medusaInStock} SKU's met voorraad zouden naar 0 gaan; niets toegepast (controleer ChannelDock)`
  }
  return null
}
