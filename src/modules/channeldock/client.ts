import type { CdOrderInput, CdOrderRef, CdStockRecord, ChannelDockClient } from "./types"

/**
 * HTTP-client voor de ChannelDock seller-API (v2).
 *
 * ⚠️ TE VERIFIËREN vóór livegang (Postman-docs van ChannelDock, achter login):
 *   - exacte paden in CD_PATHS en de veldnamen in toCdPayload/fromCd*;
 *   - authenticatie: publieke help noemt zowel headers `api_key`/`api_secret`
 *     als Basic auth (key = gebruikersnaam, secret = wachtwoord). We sturen beide.
 * Alleen deze file kent ChannelDock-veldnamen; de rest van de koppeling niet.
 */
export const CD_PATHS = {
  searchOrder: "/searchorder", // bekend uit publieke help (Returnless-koppeling)
  orders: "/orders", // ⚠️ aanname
  order: (id: string) => `/orders/${encodeURIComponent(id)}`, // ⚠️ aanname
  cancel: (id: string) => `/orders/${encodeURIComponent(id)}/cancel`, // ⚠️ aanname
  stock: "/stock", // ⚠️ aanname
}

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
}

export class ChannelDockHttpError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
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
      api_key: this.o.apiKey,
      api_secret: this.o.apiSecret,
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
        // Netwerkfout: alleen GET's opnieuw proberen (POST kan al aangekomen zijn → dedupe via searchOrder).
        if (method === "GET" && attempt < max) {
          await this.sleep(500 * 2 ** attempt)
          continue
        }
        throw new ChannelDockHttpError(0, `ChannelDock ${method} ${path}: ${e?.message ?? e}`)
      }
      clearTimeout(t)
      if ((res.status === 429 || res.status >= 500) && attempt < max && (method === "GET" || res.status === 429)) {
        const ra = Number(res.headers.get("retry-after") ?? res.headers.get("x-ratelimit-reset") ?? 0)
        await this.sleep(ra > 0 && ra < 120 ? ra * 1000 : 500 * 2 ** attempt)
        continue
      }
      if (res.status === 404) return null
      if (!res.ok) {
        const text = (await res.text().catch(() => "")).slice(0, 300)
        throw new ChannelDockHttpError(res.status, `ChannelDock ${method} ${path}: HTTP ${res.status} ${text}`)
      }
      return res.json().catch(() => ({}))
    }
  }

  async findOrderByReference(reference: string): Promise<CdOrderRef | null> {
    const r = await this.req("GET", CD_PATHS.searchOrder, undefined, { external_reference: reference })
    const list: any[] = Array.isArray(r) ? r : r?.orders ?? r?.data ?? []
    const hit = list.find((o) => [o?.external_reference, o?.reference, o?.order_reference].includes(reference))
    return hit ? fromCdOrder(hit) : null
  }

  async createOrder(input: CdOrderInput): Promise<CdOrderRef> {
    const r = await this.req("POST", CD_PATHS.orders, toCdPayload(input))
    const ref = fromCdOrder(r?.order ?? r)
    if (!ref.id) throw new Error("ChannelDock: geen order-id in antwoord")
    return ref
  }

  async getOrder(id: string): Promise<CdOrderRef | null> {
    const r = await this.req("GET", CD_PATHS.order(id))
    return r ? fromCdOrder(r?.order ?? r) : null
  }

  async cancelOrder(id: string): Promise<void> {
    await this.req("POST", CD_PATHS.cancel(id), {})
  }

  async getStock(skus: string[]): Promise<CdStockRecord[]> {
    const out: CdStockRecord[] = []
    for (let i = 0; i < skus.length; i += 50) {
      const r = await this.req("GET", CD_PATHS.stock, undefined, { sku: skus.slice(i, i + 50).join(",") })
      const list: any[] = Array.isArray(r) ? r : r?.stock ?? r?.data ?? []
      for (const s of list) {
        const sku = String(s?.sku ?? s?.ean ?? "")
        // Per locatie als ChannelDock dat uitsplitst, anders één regel met locatienaam.
        const locs: any[] = Array.isArray(s?.locations) ? s.locations : [s]
        for (const l of locs) {
          out.push({ sku, location: String(l?.location ?? l?.warehouse ?? l?.name ?? ""), stock: Number(l?.stock ?? l?.quantity ?? 0), reserved: Number(l?.reserved ?? 0) })
        }
      }
    }
    return out
  }
}

/** Medusa-order → ChannelDock-body. ⚠️ Veldnamen verifiëren. */
export function toCdPayload(o: CdOrderInput) {
  const addr = (a: CdOrderInput["shipping_address"]) => ({
    first_name: a.first_name,
    last_name: a.last_name,
    company: a.company ?? "",
    address_line_1: a.address_1,
    address_line_2: a.address_2 ?? "",
    zip_code: a.postal_code,
    city: a.city,
    country_code: a.country_code,
    phone: a.phone ?? "",
  })
  return {
    external_reference: o.reference,
    order_number: o.display_id != null ? `RC-${o.display_id}` : o.reference,
    order_date: o.created_at,
    email: o.email,
    currency: o.currency,
    shipping_address: addr(o.shipping_address),
    billing_address: addr(o.billing_address),
    shipping_costs: o.shipping_total,
    total: o.total,
    products: o.lines.map((l) => ({ sku: l.sku, ean: l.ean, title: l.title, quantity: l.quantity, price: l.unit_price, ...(l.weight_g ? { weight: l.weight_g } : {}) })),
  }
}

export function fromCdOrder(r: any): CdOrderRef {
  const status = r?.status != null ? String(r.status) : null
  const shipped = Boolean(r?.shipped) || /shipped|verzonden|sent|delivered/i.test(status ?? "")
  return { id: String(r?.id ?? r?.order_id ?? ""), status, shipped }
}
