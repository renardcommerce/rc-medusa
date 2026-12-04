import { HttpChannelDockClient, toCdPayload, fromCdOrder, CD_PATHS } from "../client"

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
const ADDR = { first_name: "A", last_name: "B", address_1: "S 1", postal_code: "1234 AB", city: "X", country_code: "NL" }
const ORDER = { reference: "order_1", display_id: 12, email: "a@b.c", currency: "EUR", created_at: "2026-01-01T00:00:00.000Z", shipping_address: ADDR, billing_address: ADDR, lines: [{ sku: "E", ean: "E", title: "T", quantity: 2, unit_price: 5 }], shipping_total: 0, total: 10 }
const opts = (f: any) => ({ apiUrl: "https://cd.test/api", apiKey: "k", apiSecret: "s", fetch: f, sleep: async () => {} })

describe("ChannelDock HTTP-client (nep-fetch, geen netwerk)", () => {
  it("stuurt auth-headers en zoekt op externe referentie", async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: { orders: [{ id: 77, external_reference: "order_1", status: "open" }] } }])
    const c = new HttpChannelDockClient(opts(f))
    expect(await c.findOrderByReference("order_1")).toEqual({ id: "77", status: "open", shipped: false })
    expect(calls[0].url).toBe("https://cd.test/api" + CD_PATHS.searchOrder + "?external_reference=order_1")
    expect(calls[0].headers.api_key).toBe("k")
    expect(calls[0].headers.authorization).toBe("Basic " + Buffer.from("k:s").toString("base64"))
  })
  it("POST wordt NIET blind herhaald bij 500 (dubbele order voorkomen)", async () => {
    const { f, calls } = fakeFetch([{ status: 500, body: "boom" }])
    const c = new HttpChannelDockClient(opts(f))
    await expect(c.createOrder(ORDER)).rejects.toThrow(/HTTP 500/)
    expect(calls).toHaveLength(1)
  })
  it("429 → wacht en probeert opnieuw; GET 503 ook", async () => {
    const { f, calls } = fakeFetch([{ status: 429, headers: { "retry-after": "1" } }, { status: 503 }, { status: 200, body: [] }])
    const c = new HttpChannelDockClient(opts(f))
    expect(await c.getStock(["A"])).toEqual([])
    expect(calls).toHaveLength(3)
  })
  it("voorraad per locatie uitsplitsen; 404 bij order = null", async () => {
    const { f } = fakeFetch([
      { status: 200, body: { stock: [{ sku: "A", locations: [{ location: "E-Freight", stock: 5, reserved: 1 }, { location: "LVB", stock: 99 }] }] } },
      { status: 404 },
    ])
    const c = new HttpChannelDockClient(opts(f))
    expect(await c.getStock(["A"])).toEqual([
      { sku: "A", location: "E-Freight", stock: 5, reserved: 1 },
      { sku: "A", location: "LVB", stock: 99, reserved: 0 },
    ])
    expect(await c.getOrder("x")).toBeNull()
  })
  it("payload-mapping en verzonden-status", () => {
    const p = toCdPayload({ reference: "order_1", display_id: 12, email: "a@b.c", currency: "EUR", created_at: "2026-01-01T00:00:00.000Z", shipping_address: { first_name: "A", last_name: "B", address_1: "S 1", postal_code: "1234 AB", city: "X", country_code: "NL" }, billing_address: { first_name: "A", last_name: "B", address_1: "S 1", postal_code: "1234 AB", city: "X", country_code: "NL" }, lines: [{ sku: "E", ean: "E", title: "T", quantity: 2, unit_price: 5 }], shipping_total: 0, total: 10 })
    expect(p.external_reference).toBe("order_1")
    expect(p.order_number).toBe("RC-12")
    expect(p.products[0]).toEqual({ sku: "E", ean: "E", title: "T", quantity: 2, price: 5 })
    expect(toCdPayload({ ...ORDER, lines: [{ ...ORDER.lines[0], weight_g: 120 }] }).products[0].weight).toBe(120)
    expect(fromCdOrder({ id: 1, status: "Shipped" }).shipped).toBe(true)
  })
  it("weigert zonder sleutels", () => {
    expect(() => new HttpChannelDockClient({ apiUrl: "x", apiKey: "", apiSecret: "" })).toThrow()
  })
})
