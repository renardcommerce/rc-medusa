import type { CdOrderInput, CdOrderRef, CdStockRecord, ChannelDockClient } from "./types"

/**
 * HTTP-client voor de ChannelDock seller-API (v2).
 *
 * Volgens de publieke API-docs (docs.channeldock.com, Postman-collectie
 * "ChannelDock API V2", nagekeken 11-12). apiUrl eindigt op /portal/api/v2/seller.
 * - Auth: headers `api-key` en `api-secret` (met koppelteken); Basic auth als reserve.
 * - 1.000 calls per uur per key; bij 429 staat in X-RateLimit-Reset een UNIX-tijdstip.
 * Alleen deze file kent ChannelDock-veldnamen; de rest van de koppeling niet.
 */
export const CD_PATHS = {
  searchOrder: "/searchorder", // POST {order_number}: zoekt op CD-id, order_id of seq_order_id
  orders: "/orders", // POST = handmatige order aanmaken; GET ?page=1&id= = ophalen; DELETE {id} = verwijderen
  inventory: "/inventory", // GET ?page=1&eans=…&include_fulfillment_center_stock=true
}

/** Max. aantal EAN's per voorraad-call (meer geeft HTTP 422). */
export const CD_EANS_PER_CALL = 50

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  status: number
  ok: boolean
  headers: { get(name: string): string | null }
  json(): Promise<any>
  text(): Promise<string>
}>

export type HttpClientOptions = {
  apiUrl: string
  apiKey: string
  apiSecret: string
  fetch?: FetchLike
  timeoutMs?: number
  maxRetries?: number
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

export class ChannelDockHttpError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

/** Wachttijd na 429/5xx: Retry-After (seconden) of X-RateLimit-Reset (UNIX-tijdstip), anders exponentieel. */
export function retryDelayMs(headers: { get(name: string): string | null }, attempt: number, now = Date.now()): number {
  const retryAfter = Number(headers.get("retry-after") ?? 0)
  if (retryAfter > 0 && retryAfter <= 120) return retryAfter * 1000
  const reset = Number(headers.get("x-ratelimit-reset") ?? 0)
  if (reset > 1e9) {
    const ms = reset * 1000 - now
    if (ms > 0 && ms <= 120_000) return ms
  }
  return 500 * 2 ** attempt
}

export class HttpChannelDockClient implements ChannelDockClient {
  private f: FetchLike
  private sleep: (ms: number) => Promise<void>
  constructor(private o: HttpClientOptions) {
    if (!o.apiKey || !o.apiSecret) throw new Error("ChannelDock: API-key/secret ontbreken")
    this.f = o.fetch ?? (globalThis.fetch as unknown as FetchLike)
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  }

  private async req(method: string, path: string, body?: unknown, query?: Record<string, string>): Promise<any> {
    const url = new URL(this.o.apiUrl + path)
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v)
    const headers: Record<string, string> = {
      accept: "application/json",
      "api-key": this.o.apiKey,
      "api-secret": this.o.apiSecret,
      authorization: "Basic " + Buffer.from(`${this.o.apiKey}:${this.o.apiSecret}`).toString("base64"),
    }
    if (body !== undefined) headers["content-type"] = "application/json"
    const max = this.o.maxRetries ?? 3
    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController()
      const t = setTimeout(() => ctrl.abort(), this.o.timeoutMs ?? 15000)
      let res
      try {
        res = await this.f(url.toString(), { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal })
      } catch (e: any) {
        clearTimeout(t)
        // Netwerkfout: alleen GET's opnieuw proberen (POST kan al aangekomen zijn → dedupe via searchorder).
        if (method === "GET" && attempt < max) {
          await this.sleep(500 * 2 ** attempt)
          continue
        }
        throw new ChannelDockHttpError(0, `ChannelDock ${method} ${path}: ${e?.message ?? e}`)
      }
      clearTimeout(t)
      // 429 = niet verwerkt → altijd veilig opnieuw. 5xx alleen bij GET.
      if ((res.status === 429 || res.status >= 500) && attempt < max && (method === "GET" || res.status === 429)) {
        await this.sleep(retryDelayMs(res.headers, attempt, this.o.now?.()))
        continue
      }
      if (res.status === 404) return null
      if (!res.ok) {
        const text = (await res.text().catch(() => "")).slice(0, 300)
        throw new ChannelDockHttpError(res.status, `ChannelDock ${method} ${path}: HTTP ${res.status} ${text}`)
      }
      const json = await res.json().catch(() => ({}))
      // ChannelDock geeft fouten soms als 200 met {"response":"error"}.
      if (json && json.response === "error") {
        throw new ChannelDockHttpError(res.status, `ChannelDock ${method} ${path}: ${String(json.message ?? json.status ?? "fout").slice(0, 300)}`)
      }
      return json
    }
  }

  /** Zoekt op ons order_id (= Medusa-order-id). Niet gevonden → null. */
  async findOrderByReference(reference: string): Promise<CdOrderRef | null> {
    let r: any
    try {
      r = await this.req("POST", CD_PATHS.searchOrder, { order_number: reference })
    } catch (e: any) {
      // "niet gevonden" komt als fout terug; een echte storing (0/5xx/401) gooien we door.
      if (e instanceof ChannelDockHttpError && e.status >= 200 && e.status < 500 && e.status !== 401 && e.status !== 403 && e.status !== 429) return null
      throw e
    }
    if (!r || String(r.order_number ?? "") !== reference || !r.order_id) return null
    return fromCdOrder({ id: r.order_id, status: r.status })
  }

  async createOrder(input: CdOrderInput): Promise<CdOrderRef> {
    const r = await this.req("POST", CD_PATHS.orders, toCdPayload(input))
    const ref = fromCdOrder({ id: r?.order_id ?? r?.id, status: "order" })
    if (!ref.id) throw new Error("ChannelDock: geen order-id in antwoord")
    // partial_success: order aangemaakt, maar onbekende regels → on-hold (hold_order).
    const failed: any[] = Array.isArray(r?.order_products_failed) ? r.order_products_failed : []
    if (failed.length) ref.failed_eans = failed.map((x) => String(x?.ean ?? x?.sku ?? x ?? "?"))
    return ref
  }

  async getOrder(id: string): Promise<CdOrderRef | null> {
    const r = await this.req("GET", CD_PATHS.orders, undefined, { page: "1", id })
    const o = (r?.orders ?? []).find((x: any) => String(x?.id) === String(id))
    return o ? fromCdOrder(o) : null
  }

  /** Verwijdert de order in ChannelDock. Kan niet meer na verzending of na doorzetten naar het fulfilmentcenter. */
  async cancelOrder(id: string): Promise<void> {
    await this.req("DELETE", CD_PATHS.orders, { id: String(id) })
  }

  /** Vrije voorraad per fulfilmentcenter (available_stock), per EAN. */
  async getStock(eans: string[]): Promise<CdStockRecord[]> {
    const out: CdStockRecord[] = []
    for (let i = 0; i < eans.length; i += CD_EANS_PER_CALL) {
      const batch = eans.slice(i, i + CD_EANS_PER_CALL)
      for (let page = 1; page <= 20; page++) {
        const r = await this.req("GET", CD_PATHS.inventory, undefined, {
          page: String(page),
          eans: batch.join(","),
          include_fulfillment_center_stock: "true",
        })
        const products: any[] = r?.products ?? []
        for (const p of products) {
          const ean = String(p?.ean ?? p?.sku ?? "").trim()
          if (!ean) continue
          for (const fc of Array.isArray(p?.fulfillment_center_stock) ? p.fulfillment_center_stock : []) {
            out.push({ sku: ean, location: String(fc?.center_name ?? ""), stock: Number(fc?.available_stock ?? 0), reserved: 0 })
          }
        }
        // Een EAN kan op meer producten staan: volle pagina → volgende pagina.
        if (products.length < Number(r?.page_size ?? 50)) break
      }
    }
    return out
  }
}

const pad = (n: number) => String(n).padStart(2, "0")
/** ChannelDock wil "Y-m-d H:i:s" (we sturen UTC). */
export function cdDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return cdDate(new Date().toISOString())
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
}

/**
 * Medusa-order → body voor POST /seller/orders ("Create manual order").
 * - order_id = Medusa-order-id: daarmee vinden we hem terug (searchorder) en herkent de webhook onze orders.
 * - seq_order_id = "RC-<ordernummer>": uniek per seller, dus ChannelDock weigert zelf een tweede.
 * - Adres als shipping_address1/2: ChannelDock splitst straat en huisnummer zelf.
 * - unrecognized_product_policy=hold_order: een EAN die ChannelDock niet kent → order wordt
 *   aangemaakt maar on-hold gezet (in plaats van stil een lege regel). Kent hij géén enkele regel,
 *   dan weigert ChannelDock de order (fout in de log; de vangnet-job probeert later opnieuw).
 */
export function toCdPayload(o: CdOrderInput) {
  const addr = (prefix: "shipping" | "billing", a: CdOrderInput["shipping_address"]) => ({
    [`${prefix}_first_name`]: a.first_name,
    [`${prefix}_last_name`]: a.last_name,
    [`${prefix}_company`]: a.company ?? "",
    [`${prefix}_address1`]: a.address_1,
    [`${prefix}_address2`]: a.address_2 ?? "",
    [`${prefix}_zip_code`]: a.postal_code,
    [`${prefix}_city`]: a.city,
    [`${prefix}_country_code`]: a.country_code,
    [`${prefix}_email`]: o.email,
  })
  return {
    order_id: o.reference,
    ...(o.display_id != null && String(o.display_id) !== "" ? { seq_order_id: `RC-${o.display_id}` } : {}),
    order_status: "order",
    unrecognized_product_policy: "hold_order",
    order_date: cdDate(o.created_at),
    price_total: o.total,
    price_currency: o.currency,
    ...addr("shipping", o.shipping_address),
    shipping_phone_number: o.shipping_address.phone ?? "",
    ...addr("billing", o.billing_address),
    order_products: o.lines.map((l) => ({ ean: l.ean || l.sku, quantity: l.quantity, price: l.unit_price })),
  }
}

/** ChannelDock-order (Get Orders / searchorder / create) → interne ref. Verzonden = status "shipment". */
export function fromCdOrder(r: any): CdOrderRef {
  const raw = r?.order_status ?? r?.status
  const status = raw != null ? String(raw) : null
  const shipped = /^shipment$/i.test(status ?? "") || /shipped|verzonden|delivered/i.test(status ?? "")
  return { id: String(r?.id ?? r?.order_id ?? ""), status, shipped }
}
