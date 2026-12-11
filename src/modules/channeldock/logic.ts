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

/**
 * Velden voor query.graph bij het doorzetten van een order. Medusa rekent `total` zelf uit
 * en heeft daarvoor de volledige regels nodig: `items.*` (met `is_tax_inclusive`), btw-regels,
 * kortingen en verzendmethodes. Met alleen een paar losse regelvelden ontbreekt
 * `is_tax_inclusive` en telt Medusa de btw nóg een keer op de (al inclusieve) prijs:
 * RC-7 ging zo als € 21,41 naar ChannelDock in plaats van € 18,90. Zelfde les als de
 * orderbevestiging (rc-medusa #19, src/lib/order-mail.ts).
 */
export const CD_ORDER_FIELDS = [
  "id", "display_id", "email", "currency_code", "created_at", "status", "metadata",
  "total", "subtotal", "tax_total", "discount_total", "shipping_total",
  "shipping_address.*", "billing_address.*",
  "items.*", "items.tax_lines.*", "items.adjustments.*", "items.detail.*", "items.variant.weight",
  "shipping_methods.*", "shipping_methods.tax_lines.*", "shipping_methods.adjustments.*",
  "payment_collections.status",
]

/** Bedrag op centen afronden (Medusa geeft totalen met meer decimalen terug). */
export function roundMoney(n: unknown): number {
  const v = Number(n ?? 0)
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0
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
      unit_price: roundMoney(i.unit_price),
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
    shipping_total: roundMoney(o.shipping_total),
    total: roundMoney(o.total),
  }
}

export type SyncResult =
  | { action: "skipped"; reason: "not_paid" | "canceled" | "already_synced" }
  | { action: "linked_existing"; cd_order_id: string }
  | { action: "created"; cd_order_id: string; failed_eans?: string[] }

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
    return created.failed_eans?.length
      ? ({ action: "created", cd_order_id: created.id, failed_eans: created.failed_eans } as const)
      : ({ action: "created", cd_order_id: created.id } as const)
  })
}

export type CancelResult =
  | { action: "skipped"; reason: "not_synced" | "already_shipped" | "not_found" }
  | { action: "manual"; cd_order_id: string; message: string }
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
  try {
    await client.cancelOrder(cdId)
  } catch (e: any) {
    // ChannelDock weigert verwijderen zodra de order naar het fulfilmentcenter is doorgezet.
    const status = Number(e?.status ?? 0)
    if (status >= 200 && status < 500 && status !== 401 && status !== 403 && status !== 429) {
      return { action: "manual", cd_order_id: cdId, message: `ChannelDock weigert verwijderen (${String(e?.message ?? "").slice(0, 160)}); regel annulering of retour met E-Freight` }
    }
    throw e
  }
  return { action: "canceled", cd_order_id: cdId }
}

// ---------- Toewijsmail (fase 1: handmatig toewijzen) -----------------------

/** Gegevens voor de interne mail "toewijzen aan E-Freight". Geen klantgegevens behalve het land. */
export function assignAlertData(
  o: Pick<MedusaOrderLike, "id" | "display_id" | "shipping_address" | "items">,
  r: { cd_order_id: string; failed_eans?: string[] },
  adminUrl: string,
  centerName: string
) {
  return {
    display_id: o.display_id ?? null,
    seq_order_id: o.display_id != null && String(o.display_id) !== "" ? `RC-${o.display_id}` : null,
    cd_order_id: r.cd_order_id,
    center_name: centerName,
    country: (o.shipping_address?.country_code ?? "").toUpperCase(),
    lines: (o.items ?? []).map((i) => ({ ean: (i.variant_barcode ?? i.variant_sku ?? "").trim(), title: i.product_title ?? i.title ?? "", quantity: Number(i.quantity ?? 0) })),
    failed_eans: r.failed_eans ?? [],
    admin_url: `${adminUrl.replace(/\/+$/, "")}/app/orders/${o.id}`,
  }
}

// ---------- Tracking (webhook) ------------------------------------------------

/**
 * Handtekening controleren: HMAC-SHA256 (hex) van de ruwe body met het webhook-secret.
 * Header `X-Channeldock-Signature: sha256=<hex>` (publieke docs, 11-12). Het oude veld
 * `signature` in de body is verouderd en wordt genegeerd.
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
 * Webhook → genormaliseerde zending. ChannelDock stuurt `{ event, payload }`; alleen
 * `shipment.created` is voor ons. `payload.remote_order_id` is het order_id dat wij meestuurden
 * (= Medusa-order-id, begint met "order_"); bol-, Amazon- en andere orders hebben iets anders
 * en worden genegeerd. `payload.order_id` is het ChannelDock-id: dat gebruiken we niet.
 */
export function parseShipmentEvent(body: any): CdShipmentEvent | null {
  if (!body || typeof body !== "object") return null
  if (body.event != null && body.event !== "shipment.created") return null
  const p = body.payload && typeof body.payload === "object" ? body.payload : null
  if (!p) return null
  const order_reference = pick(p, ["remote_order_id"])
  const shipment_id = pick(p, ["id"])
  if (!order_reference || !order_reference.startsWith("order_") || !shipment_id) return null
  const url = pick(p, ["track_and_trace_url"])
  const firstTrack = Array.isArray(p.track_and_traces) ? p.track_and_traces.find((t: unknown) => t != null && String(t).trim() !== "") : null
  return {
    event_id: null,
    order_reference,
    shipment_id,
    tracking_number: pick(p, ["track_and_trace"]) ?? (firstTrack != null ? String(firstTrack).trim() : null),
    tracking_url: url && /^https:\/\//i.test(url) ? url : null,
    carrier: pick(p, ["carrier_code", "shipment_method"]),
  }
}

export type ShipmentDecision =
  | { action: "skip"; reason: "already_processed" | "order_canceled" | "not_synced" }
  | { action: "park"; reason: "no_tracking" }
  | { action: "create" }

/**
 * Wat doen we met een zending? Idempotent per ChannelDock-zending-id (niet per order):
 * een order kan meerdere labels krijgen (RC-7: eerst een label zonder vervoerder, daarna de echte).
 * Een zending zonder trackingnummer (bv. "GEEN VERZENDREGEL", remote_label_id "0") is geen echte
 * verzending: die parkeren we (geen fulfilment, geen mail) en we onthouden hem NIET als verwerkt,
 * zodat dezelfde zending later alsnog kan worden verwerkt als ChannelDock hem met tracking opnieuw stuurt.
 */
export function decideShipment(
  o: Pick<MedusaOrderLike, "status" | "metadata">,
  ev: CdShipmentEvent
): ShipmentDecision {
  if (o.status === "canceled") return { action: "skip", reason: "order_canceled" }
  if (!o.metadata?.[META_CD_ORDER_ID]) return { action: "skip", reason: "not_synced" }
  const done = (o.metadata?.[META_CD_SHIPMENTS] as string[] | undefined) ?? []
  if (done.includes(ev.shipment_id)) return { action: "skip", reason: "already_processed" }
  if (!ev.tracking_number) return { action: "park", reason: "no_tracking" }
  return { action: "create" }
}

export type FulfillmentLike = {
  id: string
  created_at?: string | Date | null
  shipped_at?: string | Date | null
  canceled_at?: string | Date | null
  labels?: { id?: string; tracking_number?: string | null }[] | null
}

/**
 * Alle artikelen zijn al verzonden, maar er komt een zending mét tracking binnen
 * (RC-7: eerder fulfilment zonder tracking, of een extra pakket). Aan welke fulfilment hangen we
 * het trackingnummer? Voorkeur: de nieuwste niet-geannuleerde zonder trackingnummer; anders de
 * nieuwste niet-geannuleerde (extra pakket). null = niets om aan te hangen.
 * Hangt dit trackingnummer er al (bv. vorige poging liep vast op de mail), dan dezelfde fulfilment
 * zonder nieuw label: de mail gaat dan alsnog, en de idempotency-key voorkomt een dubbele mail.
 */
export function pickTrackingTarget(
  fulfillments: FulfillmentLike[],
  trackingNumber: string
): { action: "attach"; fulfillment_id: string; shipped: boolean; already_attached: boolean } | { action: "skip"; reason: "no_fulfillment" } {
  const live = fulfillments.filter((f) => !f.canceled_at)
  const has = (f: FulfillmentLike) => (f.labels ?? []).some((l) => (l?.tracking_number ?? "").trim() !== "")
  const existing = live.find((f) => (f.labels ?? []).some((l) => l?.tracking_number === trackingNumber))
  if (existing) return { action: "attach", fulfillment_id: existing.id, shipped: !!existing.shipped_at, already_attached: true }
  const newest = [...live].sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())
  const target = newest.find((f) => !has(f)) ?? newest[0]
  if (!target) return { action: "skip", reason: "no_fulfillment" }
  return { action: "attach", fulfillment_id: target.id, shipped: !!target.shipped_at, already_attached: false }
}

// ---------- Voorraad ---------------------------------------------------------

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")

/**
 * Vrije E-Freight-voorraad per EAN: alleen het fulfilmentcenter E-Freight
 * (available_stock), minus buffer, nooit negatief.
 * LVB, FBA, onderweg en andere centers tellen NOOIT mee.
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
 * Voorraadcorrectie plannen. Regel (besluit R 11-12): de webshopvoorraad is een
 * vaste toewijzing (eenmalig 1 doos per artikel). De sync mag die alleen VERLAGEN,
 * als E-Freight minder vrij heeft dan de webshop. Nooit verhogen of aanvullen:
 * een nieuwe doos is een handmatig besluit (scripts/voorraad-efreight.ts).
 * - EAN's die ChannelDock niet teruggeeft (of zonder E-Freight-regel): NIET wijzigen, wel melden;
 * - nieuwe stand = min(huidige stand, vrij E-Freight). Medusa trekt eigen reserveringen
 *   daar nog vanaf: liever tijdelijk iets te weinig tonen dan oververkopen;
 * - alleen regels die echt lager worden.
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
    const from = Math.max(0, Math.floor(Number(m.stocked_quantity) || 0))
    const to = Math.min(from, free.get(m.sku)!)
    if (to < from) changes.push({ sku: m.sku, inventory_item_id: m.inventory_item_id, from, to })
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
