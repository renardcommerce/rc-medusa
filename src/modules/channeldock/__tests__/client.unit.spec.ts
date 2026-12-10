import { HttpChannelDockClient, toCdPayload, fromCdOrder, retryDelayMs, cdDate, CD_PATHS } from "../client"

// Antwoorden en velden volgen de publieke ChannelDock-docs (docs.channeldock.com, 11-12).
function fakeFetch(responses: { status: number; body?: any; headers?: Record<string, string> }[]) {
  const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] = []
  const f = async (url: string, init: any) => {
    calls.push({ url, ...init })
    const r = responses.shift() ?? { status: 200, body: {} }
    return {
      status: r.status,
      ok: r.status >= 200 && r.status < 300,
      headers: { get: (n: string) => r.headers?.[n.toLowerCase()] ?? null },
      json: async () => r.body,
      text: async () => JSON.stringify(r.body ?? ""),
    }
  }
  return { f, calls }
}
const ADDR = { first_name: "A", last_name: "B", address_1: "Straat 1A", postal_code: "1234 AB", city: "X", country_code: "NL", phone: "+31600000000" }
const ORDER = { reference: "order_1", display_id: 12, email: "a@b.c", currency: "EUR", created_at: "2026-01-01T09:05:03.000Z", shipping_address: ADDR, billing_address: ADDR, lines: [{ sku: "8720000000001", ean: "8720000000001", title: "T", quantity: 2, unit_price: 5 }], shipping_total: 0, total: 10 }
const API = "https://cd.test/portal/api/v2/seller"
const opts = (f: any) => ({ apiUrl: API, apiKey: "k", apiSecret: "s", fetch: f, sleep: async () => {} })

describe("ChannelDock HTTP-client (nep-fetch, geen netwerk)", () => {
  it("auth-headers api-key / api-secret (met koppelteken) + Basic als reserve", async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: { response: "success", orders: [] } }])
    await new HttpChannelDockClient(opts(f)).getOrder("1")
    expect(calls[0].headers["api-key"]).toBe("k")
    expect(calls[0].headers["api-secret"]).toBe("s")
    expect(calls[0].headers.api_key).toBeUndefined()
    expect(calls[0].headers.authorization).toBe("Basic " + Buffer.from("k:s").toString("base64"))
  })

  it("zoeken: POST /searchorder met order_number; alleen exacte match telt", async () => {
    const { f, calls } = fakeFetch([
      { status: 200, body: { order_number: "order_1", order_id: "88210", status: "order" } },
      { status: 200, body: { order_number: "iets-anders", order_id: "5", status: "order" } },
      { status: 404 },
      { status: 200, body: { response: "error", message: "Order not found" } },
    ])
    const c = new HttpChannelDockClient(opts(f))
    expect(await c.findOrderByReference("order_1")).toEqual({ id: "88210", status: "order", shipped: false })
    expect(calls[0].method).toBe("POST")
    expect(calls[0].url).toBe(API + CD_PATHS.searchOrder)
    expect(JSON.parse(calls[0].body!)).toEqual({ order_number: "order_1" })
    expect(await c.findOrderByReference("order_1")).toBeNull()
    expect(await c.findOrderByReference("order_1")).toBeNull()
    expect(await c.findOrderByReference("order_1")).toBeNull()
  })

  it("zoeken bij storing (401/500) gooit door, zodat er niet blind een tweede order komt", async () => {
    const { f } = fakeFetch([{ status: 401, body: "nope" }, { status: 500 }])
    const c = new HttpChannelDockClient(opts(f))
    await expect(c.findOrderByReference("order_1")).rejects.toThrow(/HTTP 401/)
    await expect(c.findOrderByReference("order_1")).rejects.toThrow(/HTTP 500/)
  })

  it("order aanmaken: POST /orders, id uit order_id; POST nooit blind herhaald bij 500", async () => {
    const { f, calls } = fakeFetch([
      { status: 200, body: { response: "success", message: "Created new order: 88212", order_id: 88212 } },
      { status: 500, body: "boom" },
    ])
    const c = new HttpChannelDockClient(opts(f))
    expect(await c.createOrder(ORDER)).toEqual({ id: "88212", status: "order", shipped: false })
    expect(calls[0].url).toBe(API + "/orders")
    await expect(c.createOrder(ORDER)).rejects.toThrow(/HTTP 500/)
    expect(calls).toHaveLength(2)
  })

  it("onbekende EAN: hold_order meegestuurd; partial_success → failed_eans", async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: { response: "partial_success", order_id: 88213, order_products_failed: [{ ean: "8720000000001", reason: "unknown" }] } }])
    const ref = await new HttpChannelDockClient(opts(f)).createOrder(ORDER)
    expect(ref).toEqual({ id: "88213", status: "order", shipped: false, failed_eans: ["8720000000001"] })
    expect(JSON.parse(calls[0].body!).unrecognized_product_policy).toBe("hold_order")
  })

  it("fout als 200 met response=error (bv. dubbele seq_order_id) → exception", async () => {
    const { f } = fakeFetch([{ status: 200, body: { response: "error", message: "seq_order_id already exists" } }])
    await expect(new HttpChannelDockClient(opts(f)).createOrder(ORDER)).rejects.toThrow(/seq_order_id already exists/)
  })

  it("order ophalen: GET /orders?page=1&id=…; status 'shipment' = verzonden", async () => {
    const { f, calls } = fakeFetch([
      { status: 200, body: { response: "success", orders: [{ id: 88210, order_id: "order_1", order_status: "shipment" }] } },
      { status: 200, body: { response: "success", orders: [] } },
    ])
    const c = new HttpChannelDockClient(opts(f))
    expect(await c.getOrder("88210")).toEqual({ id: "88210", status: "shipment", shipped: true })
    expect(calls[0].url).toBe(API + "/orders?page=1&id=88210")
    expect(await c.getOrder("1")).toBeNull()
  })

  it("annuleren = DELETE /orders met {id}", async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: { response: "success", message: "Deleted order: 88210" } }])
    await new HttpChannelDockClient(opts(f)).cancelOrder("88210")
    expect(calls[0].method).toBe("DELETE")
    expect(calls[0].url).toBe(API + "/orders")
    expect(JSON.parse(calls[0].body!)).toEqual({ id: "88210" })
  })

  it("voorraad: /inventory met eans en fulfilmentcenter-voorraad, per EAN en center", async () => {
    const { f, calls } = fakeFetch([
      {
        status: 200,
        body: {
          response: "success", page: 1, page_size: 50, products: [
            { ean: "A", sku: "A", stock: 900, total_lvb_stock: 400, fulfillment_center_stock: [{ center_id: 3, center_name: "E-Freight", total_stock: 120, available_stock: 100 }, { center_name: "Ander FC", available_stock: 7 }] },
            { ean: "B", sku: "B", stock: 10, fulfillment_center_stock: [] },
          ],
        },
      },
    ])
    const recs = await new HttpChannelDockClient(opts(f)).getStock(["A", "B"])
    expect(recs).toEqual([
      { sku: "A", location: "E-Freight", stock: 100, reserved: 0 },
      { sku: "A", location: "Ander FC", stock: 7, reserved: 0 },
    ])
    const u = new URL(calls[0].url)
    expect(u.pathname).toBe("/portal/api/v2/seller/inventory")
    expect(u.searchParams.get("eans")).toBe("A,B")
    expect(u.searchParams.get("include_fulfillment_center_stock")).toBe("true")
    expect(u.searchParams.get("page")).toBe("1")
  })

  it("voorraad: max 50 EAN's per call; volle pagina → volgende pagina", async () => {
    const eans = Array.from({ length: 60 }, (_, i) => `E${i}`)
    const full = Array.from({ length: 50 }, (_, i) => ({ ean: `E${i}`, fulfillment_center_stock: [] }))
    const { f, calls } = fakeFetch([
      { status: 200, body: { page_size: 50, products: full } },
      { status: 200, body: { page_size: 50, products: [] } },
      { status: 200, body: { page_size: 50, products: [] } },
    ])
    await new HttpChannelDockClient(opts(f)).getStock(eans)
    expect(calls).toHaveLength(3)
    expect(new URL(calls[0].url).searchParams.get("eans")!.split(",")).toHaveLength(50)
    expect(new URL(calls[1].url).searchParams.get("page")).toBe("2")
    expect(new URL(calls[2].url).searchParams.get("eans")!.split(",")).toHaveLength(10)
  })

  it("429 → wacht en probeert opnieuw; GET 503 ook", async () => {
    const { f, calls } = fakeFetch([{ status: 429, headers: { "retry-after": "1" } }, { status: 503 }, { status: 200, body: { products: [] } }])
    expect(await new HttpChannelDockClient(opts(f)).getStock(["A"])).toEqual([])
    expect(calls).toHaveLength(3)
  })

  it("X-RateLimit-Reset is een UNIX-tijdstip, geen aantal seconden", () => {
    const now = 1_800_000_000_000
    const h = (o: Record<string, string>) => ({ get: (n: string) => o[n] ?? null })
    expect(retryDelayMs(h({ "x-ratelimit-reset": String(now / 1000 + 30) }), 0, now)).toBe(30_000)
    expect(retryDelayMs(h({ "x-ratelimit-reset": String(now / 1000 + 3600) }), 1, now)).toBe(1000) // te ver weg → backoff
    expect(retryDelayMs(h({ "retry-after": "2" }), 0, now)).toBe(2000)
  })

  it("order-body volgens 'Create manual order'", () => {
    const p = toCdPayload(ORDER)
    expect(p.order_id).toBe("order_1")
    expect(p.seq_order_id).toBe("RC-12")
    expect(p.order_status).toBe("order")
    expect(p.order_date).toBe("2026-01-01 09:05:03")
    expect(p.price_total).toBe(10)
    expect(p.price_currency).toBe("EUR")
    expect(p).toMatchObject({
      shipping_first_name: "A", shipping_last_name: "B", shipping_address1: "Straat 1A", shipping_zip_code: "1234 AB",
      shipping_city: "X", shipping_country_code: "NL", shipping_email: "a@b.c", shipping_phone_number: "+31600000000",
      billing_address1: "Straat 1A", billing_email: "a@b.c",
    })
    expect(p.order_products).toEqual([{ ean: "8720000000001", quantity: 2, price: 5 }])
    expect("seq_order_id" in toCdPayload({ ...ORDER, display_id: null })).toBe(false)
    expect(cdDate("geen datum")).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })

  it("verzonden-status", () => {
    expect(fromCdOrder({ id: 1, order_status: "shipment" }).shipped).toBe(true)
    expect(fromCdOrder({ id: 1, order_status: "order" }).shipped).toBe(false)
    expect(fromCdOrder({ id: 1, status: "Shipped" }).shipped).toBe(true)
  })

  it("weigert zonder sleutels", () => {
    expect(() => new HttpChannelDockClient({ apiUrl: "x", apiKey: "", apiSecret: "" })).toThrow()
  })
})
