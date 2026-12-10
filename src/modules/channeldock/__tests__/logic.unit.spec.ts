import { createHmac } from "crypto"
import {
  assignAlertData,
  META_CD_ORDER_ID,
  META_CD_SHIPMENTS,
  cancelOrder,
  computeFreeStock,
  decideShipment,
  parseShipmentEvent,
  planStockLevels,
  stockPlanBlockReason,
  syncOrder,
  toCdOrder,
  verifySignature,
  type MedusaOrderLike,
} from "../logic"
import { readChannelDockConfig, isChannelDockReady } from "../config"
import { MockChannelDock, makeLock } from "../test-utils/mock-client"

const baseOrder = (over: Partial<MedusaOrderLike> = {}): MedusaOrderLike => ({
  id: "order_01TEST",
  display_id: 1001,
  email: "klant@example.com",
  currency_code: "eur",
  created_at: "2026-12-04T10:00:00Z",
  payment_status: "captured",
  status: "pending",
  metadata: {},
  shipping_total: 0,
  total: 21.95,
  shipping_address: { first_name: "Sanne", last_name: "V", address_1: "Straat 1", postal_code: "1234 AB", city: "Amsterdam", country_code: "nl" },
  items: [{ title: "2 m", product_title: "CAT8 plat", variant_sku: "8720648987786", variant_barcode: "8720648987786", quantity: 1, unit_price: 21.95 }],
  ...over,
})

function harness(order: MedusaOrderLike) {
  const db = { order: structuredClone(order) }
  const client = new MockChannelDock()
  const deps = {
    client,
    withLock: makeLock(),
    loadOrder: async () => structuredClone(db.order),
    saveCdOrderId: async (_id: string, cd: string) => {
      db.order.metadata = { ...(db.order.metadata ?? {}), [META_CD_ORDER_ID]: cd }
    },
  }
  return { db, client, deps }
}

describe("ChannelDock: order → ChannelDock (idempotent)", () => {
  it("maakt precies één order aan, ook als hetzelfde event opnieuw komt", async () => {
    const { db, client, deps } = harness(baseOrder())
    expect(await syncOrder("order_01TEST", deps)).toEqual({ action: "created", cd_order_id: "1000" })
    expect(await syncOrder("order_01TEST", deps)).toEqual({ action: "skipped", reason: "already_synced" })
    expect(client.calls.create).toBe(1)
    expect(db.order.metadata?.[META_CD_ORDER_ID]).toBe("1000")
  })

  it("parallelle dubbele events → nog steeds één order (slot per order)", async () => {
    const { client, deps } = harness(baseOrder())
    client.delayMs = 20
    const r = await Promise.all([syncOrder("order_01TEST", deps), syncOrder("order_01TEST", deps), syncOrder("order_01TEST", deps)])
    expect(client.calls.create).toBe(1)
    expect(r.filter((x) => x.action === "created")).toHaveLength(1)
  })

  it("crash na aanmaken maar vóór opslaan → bij herlevering koppelen, niet opnieuw aanmaken", async () => {
    const { db, client, deps } = harness(baseOrder())
    await client.createOrder(toCdOrder(db.order)) // ChannelDock heeft hem al, metadata niet
    const r = await syncOrder("order_01TEST", deps)
    expect(r).toEqual({ action: "linked_existing", cd_order_id: "1000" })
    expect(client.calls.create).toBe(1)
  })

  it("onbetaalde of geannuleerde order gaat niet naar ChannelDock", async () => {
    for (const o of [baseOrder({ payment_status: "awaiting" }), baseOrder({ status: "canceled" })]) {
      const { client, deps } = harness(o)
      expect((await syncOrder(o.id, deps)).action).toBe("skipped")
      expect(client.calls.create).toBe(0)
    }
  })

  it("mapping: EAN/SKU, aantallen, adres in hoofdletters-landcode; weigert regel zonder SKU", () => {
    const cd = toCdOrder(baseOrder())
    expect(cd.reference).toBe("order_01TEST")
    expect(cd.lines).toEqual([{ sku: "8720648987786", ean: "8720648987786", title: "CAT8 plat", quantity: 1, unit_price: 21.95, weight_g: null }])
    expect(toCdOrder(baseOrder({ items: [{ variant_sku: "E", quantity: 1, variant_weight: 84.6 }] })).lines[0].weight_g).toBe(85)
    expect(cd.shipping_address.country_code).toBe("NL")
    expect(cd.billing_address).toEqual(cd.shipping_address)
    expect(() => toCdOrder(baseOrder({ items: [{ title: "x", quantity: 1 }] }))).toThrow(/geen SKU/)
    expect(() => toCdOrder(baseOrder({ shipping_address: { first_name: "x" } }))).toThrow(/onvolledig/)
  })
})

describe("ChannelDock: onbekende EAN en toewijsmail (fase 1)", () => {
  it("onbekende EAN → order wel aangemaakt, resultaat noemt de EAN (on-hold)", async () => {
    const { db, client, deps } = harness(baseOrder())
    client.unknownEans = ["8720648987786"]
    expect(await syncOrder(db.order.id, deps)).toEqual({ action: "created", cd_order_id: "1000", failed_eans: ["8720648987786"] })
    expect(client.calls.create).toBe(1)
  })
  it("maildata: ordernummer, zoekterm RC-nr, regels, admin-link; geen naam/adres van de klant", () => {
    const d = assignAlertData(baseOrder(), { cd_order_id: "88212" }, "https://api.rcchoice.nl/", "E-Freight Forwarding BV")
    expect(d).toEqual({
      display_id: 1001,
      seq_order_id: "RC-1001",
      cd_order_id: "88212",
      center_name: "E-Freight Forwarding BV",
      country: "NL",
      lines: [{ ean: "8720648987786", title: "CAT8 plat", quantity: 1 }],
      failed_eans: [],
      admin_url: "https://api.rcchoice.nl/app/orders/order_01TEST",
    })
    expect(JSON.stringify(d)).not.toMatch(/Sanne|Straat|1234 AB|klant@example/)
  })
})

describe("ChannelDock: annulering", () => {
  it("annuleert een nog niet verzonden order", async () => {
    const { db, client, deps } = harness(baseOrder())
    await syncOrder(db.order.id, deps)
    expect(await cancelOrder(db.order, client)).toEqual({ action: "canceled", cd_order_id: "1000" })
    expect(client.orders.get("1000")?.status).toBe("canceled")
  })
  it("annuleert NIET als ChannelDock al verzonden heeft", async () => {
    const { db, client, deps } = harness(baseOrder())
    await syncOrder(db.order.id, deps)
    client.orders.get("1000")!.shipped = true
    expect(await cancelOrder(db.order, client)).toEqual({ action: "skipped", reason: "already_shipped" })
    expect(client.calls.cancel).toBe(0)
  })
  it("ChannelDock weigert verwijderen (al doorgezet naar E-Freight) → handmatig, geen crash", async () => {
    const { db, client, deps } = harness(baseOrder())
    await syncOrder(db.order.id, deps)
    client.cancelOrder = async () => {
      throw Object.assign(new Error("Order is synced to a fulfillment center"), { status: 200 })
    }
    const r = await cancelOrder(db.order, client)
    expect(r.action).toBe("manual")
    expect((r as any).message).toMatch(/E-Freight/)
  })
  it("storing bij annuleren (500) wordt doorgegooid, niet als 'handmatig' gezien", async () => {
    const { db, client, deps } = harness(baseOrder())
    await syncOrder(db.order.id, deps)
    client.cancelOrder = async () => {
      throw Object.assign(new Error("boom"), { status: 500 })
    }
    await expect(cancelOrder(db.order, client)).rejects.toThrow("boom")
  })
  it("niets te doen als de order nooit naar ChannelDock ging", async () => {
    const client = new MockChannelDock()
    expect(await cancelOrder({ id: "order_x", metadata: {} }, client)).toEqual({ action: "skipped", reason: "not_synced" })
  })
})

describe("ChannelDock: tracking terug (webhook)", () => {
  const secret = "whsec_test"
  // Vorm volgens de publieke docs (shipment.created, Webhook delivery-voorbeeld).
  const body = JSON.stringify({
    event: "shipment.created",
    payload: {
      id: 7701, order_id: 88210, remote_order_id: "order_01TEST", seq_order_id: "RC-1001", status: "registered",
      shipment_method: "PostNL Pakket NL", carrier_code: "postnl", track_and_trace: "3SABC", track_and_traces: ["3SABC"],
      track_and_trace_url: "https://jouw.postnl.nl/track/3SABC", order_products: [{ ean: "8720648987786", quantity: 1 }],
    },
    signature: "legacy",
  })
  it("handtekening: juist → ok, fout/leeg → geweigerd", () => {
    const sig = createHmac("sha256", secret).update(body).digest("hex")
    expect(verifySignature(body, sig, secret)).toBe(true)
    expect(verifySignature(body, `sha256=${sig}`, secret)).toBe(true)
    expect(verifySignature(body, "00" + sig.slice(2), secret)).toBe(false)
    expect(verifySignature(body, undefined, secret)).toBe(false)
    expect(verifySignature(body + " ", sig, secret)).toBe(false)
  })
  it("payload → zending; onveilige URL genegeerd; vreemde referentie geweigerd", () => {
    expect(parseShipmentEvent(JSON.parse(body))).toEqual({ event_id: null, order_reference: "order_01TEST", shipment_id: "7701", tracking_number: "3SABC", tracking_url: "https://jouw.postnl.nl/track/3SABC", carrier: "postnl" })
    const ev = (payload: any, event = "shipment.created") => ({ event, payload })
    expect(parseShipmentEvent(ev({ id: 1, remote_order_id: "order_1", track_and_trace_url: "javascript:alert(1)" }))?.tracking_url).toBeNull()
    // bol/Amazon-order (ander order_id) → negeren
    expect(parseShipmentEvent(ev({ id: 1, remote_order_id: "1234567890" }))).toBeNull()
    // ander event → negeren
    expect(parseShipmentEvent(ev({ id: 1, remote_order_id: "order_1" }, "order.updated"))).toBeNull()
    // oude vorm (velden bovenaan, zonder envelope) → negeren
    expect(parseShipmentEvent({ reference: "order_1", shipment_id: "s" })).toBeNull()
    // ChannelDock-id (payload.order_id) is NIET onze referentie
    expect(parseShipmentEvent(ev({ id: 1, order_id: "order_1" }))).toBeNull()
    // alleen track_and_traces gevuld
    expect(parseShipmentEvent(ev({ id: 2, remote_order_id: "order_1", track_and_traces: ["", "3SXYZ"] }))?.tracking_number).toBe("3SXYZ")
  })
  it("dezelfde zending twee keer → één keer verwerken", () => {
    const ev = parseShipmentEvent(JSON.parse(body))!
    const o = { status: "pending", metadata: { [META_CD_ORDER_ID]: "1000" } as Record<string, unknown> }
    expect(decideShipment(o, ev)).toEqual({ action: "create" })
    o.metadata[META_CD_SHIPMENTS] = ["7701"]
    expect(decideShipment(o, ev)).toEqual({ action: "skip", reason: "already_processed" })
    expect(decideShipment({ status: "canceled", metadata: {} }, ev).action).toBe("skip")
  })
})

describe("ChannelDock: voorraad (alleen vrij E-Freight, alleen verlagen)", () => {
  const records = [
    { sku: "A", location: "E-Freight", stock: 10, reserved: 3 },
    { sku: "A", location: "LVB", stock: 500 },
    { sku: "A", location: "Onderweg", stock: 200 },
    { sku: "B", location: "e-freight", stock: 2, reserved: 5 },
    { sku: "C", location: "LVB", stock: 40 },
  ]
  it("telt alleen E-Freight, fysiek − gereserveerd, nooit negatief", () => {
    const free = computeFreeStock(records, "E-Freight")
    expect(free.get("A")).toBe(7)
    expect(free.get("B")).toBe(0)
    expect(free.has("C")).toBe(false) // alleen LVB → geen E-Freight-voorraad bekend
  })
  it("buffer gaat eraf, maar nooit onder 0", () => {
    const free = computeFreeStock(records, "E-Freight", 2)
    expect(free.get("A")).toBe(5)
    expect(free.get("B")).toBe(0)
  })
  it("voorraadcorrectie: alleen wijzigingen; onbekende SKU niet aanraken", () => {
    const free = computeFreeStock(records, "E-Freight")
    const plan = planStockLevels(
      [
        { sku: "A", inventory_item_id: "i_a", stocked_quantity: 9 },
        { sku: "B", inventory_item_id: "i_b", stocked_quantity: 0 },
        { sku: "C", inventory_item_id: "i_c", stocked_quantity: 4 },
      ],
      free
    )
    expect(plan.changes).toEqual([{ sku: "A", inventory_item_id: "i_a", from: 9, to: 7 }])
    expect(plan.missing).toEqual(["C"])
  })
  it("nooit verhogen of aanvullen: meer vrij bij E-Freight → webshop blijft gelijk; 0 blijft 0", () => {
    const free = new Map([["A", 500], ["B", 40], ["D", 3]])
    const plan = planStockLevels(
      [
        { sku: "A", inventory_item_id: "i_a", stocked_quantity: 75 }, // 1 doos, E-Freight heeft meer → blijft 75
        { sku: "B", inventory_item_id: "i_b", stocked_quantity: 0 }, // geen webshopvoorraad → blijft 0
        { sku: "D", inventory_item_id: "i_d", stocked_quantity: 50 }, // E-Freight heeft er nog 3 → omlaag naar 3
      ],
      free
    )
    expect(plan.changes).toEqual([{ sku: "D", inventory_item_id: "i_d", from: 50, to: 3 }])
  })
})

describe("ChannelDock: vlag en config", () => {
  it("staat standaard UIT en is pas klaar met vlag én sleutels", () => {
    expect(readChannelDockConfig({}).enabled).toBe(false)
    expect(isChannelDockReady(readChannelDockConfig({ CHANNELDOCK_ENABLED: "true" }))).toBe(false)
    expect(isChannelDockReady(readChannelDockConfig({ CHANNELDOCK_ENABLED: "true", CHANNELDOCK_API_KEY: "k", CHANNELDOCK_API_SECRET: "s" }))).toBe(true)
    expect(readChannelDockConfig({ CHANNELDOCK_STOCK_BUFFER: "-3" }).stockBuffer).toBe(0)
    // Toewijsmail: standaard aan (doet pas iets met CHANNELDOCK_ENABLED=true), uit te zetten
    expect(readChannelDockConfig({}).assignAlert).toBe(true)
    expect(readChannelDockConfig({}).assignAlertTo).toBe("service@renardcommerce.com")
    expect(readChannelDockConfig({ CHANNELDOCK_ASSIGN_ALERT: "false" }).assignAlert).toBe(false)
  })
})

describe("noodrem voorraad (oververkoop/storing)", () => {
  const row = (sku: string, from: number, to: number) => ({ sku, inventory_item_id: `ii_${sku}`, from, to })

  it("blokkeert als meer dan de helft van de SKU's met voorraad ineens naar 0 gaat", () => {
    const changes = Array.from({ length: 6 }, (_, i) => row(`S${i}`, 5, 0))
    expect(stockPlanBlockReason(changes, 10)).toMatch(/6 van 10/)
  })

  it("laat normale verkoop door (een paar naar 0)", () => {
    const changes = [row("A", 3, 0), row("B", 5, 2), row("C", 1, 0)]
    expect(stockPlanBlockReason(changes, 10)).toBeNull()
  })

  it("geldt pas vanaf 10 SKU's met voorraad", () => {
    const changes = [row("A", 3, 0), row("B", 5, 0)]
    expect(stockPlanBlockReason(changes, 3)).toBeNull()
  })

  it("verhogingen tellen niet mee", () => {
    const changes = Array.from({ length: 8 }, (_, i) => row(`S${i}`, 0, 5))
    expect(stockPlanBlockReason(changes, 10)).toBeNull()
  })
})
