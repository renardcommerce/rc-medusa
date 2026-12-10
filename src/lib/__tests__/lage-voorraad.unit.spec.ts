import { readLowStockConfig, selectLowStock } from "../lage-voorraad"
import { renderTemplate } from "../../modules/resend/templates"

describe("melding lage webshopvoorraad", () => {
  it("staat standaard UIT; drempel 10", () => {
    const c = readLowStockConfig({})
    expect(c.enabled).toBe(false)
    expect(c.threshold).toBe(10)
    expect(readLowStockConfig({ LOW_STOCK_ALERT: "true", LOW_STOCK_THRESHOLD: "5" })).toMatchObject({ enabled: true, threshold: 5 })
    expect(readLowStockConfig({ LOW_STOCK_THRESHOLD: "-3" }).threshold).toBe(10)
  })

  it("meldt artikelen onder de drempel (beschikbaar = voorraad − open orders)", () => {
    const now = Date.parse("2026-12-11T07:00:00Z")
    const rows = selectLowStock(
      [
        { sku: "A", title: "CAT8 0,5 m", stocked_quantity: 75, reserved_quantity: 0 }, // ruim → niet
        { sku: "B", title: "HDMI", stocked_quantity: 12, reserved_quantity: 4 }, // 8 → wel
        { sku: "C", title: "USB", stocked_quantity: 9 }, // 9 → wel
        { sku: "D", title: "Oud", stocked_quantity: 0, updated_at: "2026-11-01T00:00:00Z" }, // lang op 0 → niet
        { sku: "E", title: "Net op", stocked_quantity: 0, updated_at: "2026-12-10T20:00:00Z" }, // vandaag uitverkocht → wel
        { sku: "F", title: "Alles gereserveerd", stocked_quantity: 3, reserved_quantity: 3 }, // 0 beschikbaar → wel
      ],
      10,
      now
    )
    expect(rows.map((r) => [r.sku, r.available, r.soldOut])).toEqual([
      ["E", 0, true],
      ["F", 0, true],
      ["B", 8, false],
      ["C", 9, false],
    ])
  })

  it("mailtemplate 'low-stock' (intern) rendert en escapet", () => {
    const m = renderTemplate("low-stock", { threshold: 10, rows: [{ sku: "B", title: "<b>HDMI</b>", available: 8, soldOut: false }, { sku: "E", title: "Net op", available: 0, soldOut: true }] })
    expect(m.subject).toBe("Lage webshopvoorraad: 2 artikelen onder 10")
    expect(m.html).toContain("&lt;b&gt;HDMI&lt;/b&gt;")
    expect(m.text).toContain("UITVERKOCHT · Net op (E)")
  })
})

describe("interne toewijsmail ChannelDock (fase 1)", () => {
  const base = {
    display_id: 1001, seq_order_id: "RC-1001", cd_order_id: "88212", center_name: "E-Freight Forwarding BV", country: "NL",
    lines: [{ ean: "8720648987786", title: "CAT8 <plat>", quantity: 2 }], failed_eans: [] as string[],
    admin_url: "https://api.rcchoice.nl/app/orders/order_01TEST",
  }
  it("onderwerp, zoekterm en klikroute; titel geëscapet", () => {
    const m = renderTemplate("channeldock-assign", base)
    expect(m.subject).toBe("Toewijzen aan E-Freight Forwarding BV: webshoporder #1001")
    expect(m.text).toContain('ChannelDock → Orders → zoek RC-1001 → "Assign to fulfillment center" → E-Freight Forwarding BV')
    expect(m.text).toContain("2 × CAT8 <plat> (EAN 8720648987786)")
    expect(m.html).toContain("CAT8 &lt;plat&gt;")
    expect(m.html).toContain("https://api.rcchoice.nl/app/orders/order_01TEST")
  })
  it("on-hold bij onbekende EAN staat in het onderwerp", () => {
    const m = renderTemplate("channeldock-assign", { ...base, failed_eans: ["8720000000001"] })
    expect(m.subject).toMatch(/^ON HOLD – /)
    expect(m.text).toContain("onbekende EAN's: 8720000000001")
  })
})
