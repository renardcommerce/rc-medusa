import { decorateCartTotals } from "@medusajs/framework/utils"
import { toCdPayload } from "../client"
import { CD_ORDER_FIELDS, roundMoney, toCdOrder, type MedusaOrderLike } from "../logic"

// RC-7 (11-12): 1 × € 11,95 + € 6,95 verzending = € 18,90 incl. 21% btw (€ 3,28).
// ChannelDock kreeg € 21,41: zonder `items.*` ontbrak `is_tax_inclusive` en telde Medusa
// de btw nog een keer op de al inclusieve productprijs (11,95 × 1,21 + 6,95).

const rc7Regels = (metInclusiefVlag: boolean) => ({
  items: [
    {
      id: "ordli_1",
      unit_price: 11.95,
      quantity: 1,
      ...(metInclusiefVlag ? { is_tax_inclusive: true } : {}),
      tax_lines: [{ rate: 21 }],
      adjustments: [],
    },
  ],
  shipping_methods: [{ id: "ordsm_1", amount: 6.95, is_tax_inclusive: true, tax_lines: [{ rate: 21 }], adjustments: [] }],
})

/** Zoals Medusa het totaal uitrekent en loadOrder het doorgeeft (BigNumber → JSON → getal). */
const medusaTotaal = (metInclusiefVlag: boolean) =>
  JSON.parse(JSON.stringify(decorateCartTotals(rc7Regels(metInclusiefVlag)))) as { total: number; tax_total: number; shipping_total: number }

const rc7 = (total: number, shipping_total: number): MedusaOrderLike => ({
  id: "order_01M9JWEHWN8Z3Q2VHJDRNR0EZE",
  display_id: 7,
  email: "test@example.com",
  currency_code: "eur",
  created_at: "2026-12-11T15:44:48Z",
  status: "pending",
  total,
  shipping_total,
  shipping_address: { first_name: "Test", last_name: "Klant", address_1: "Teststraat 1", postal_code: "1234 AB", city: "Test", country_code: "nl" },
  items: [
    {
      title: "Standaard",
      product_title: "DisplayPort naar HDMI Adapter Kabel - 4K 30Hz",
      variant_sku: "8720648987014",
      variant_barcode: "8720648987014",
      quantity: 1,
      unit_price: 11.95,
    },
  ],
})

describe("ChannelDock: ordertotaal = Medusa-totaal (incl. btw en verzending)", () => {
  it("haalt alles op wat Medusa nodig heeft om het totaal juist te berekenen", () => {
    for (const f of [
      "total",
      "shipping_total",
      "items.*",
      "items.tax_lines.*",
      "items.adjustments.*",
      "items.detail.*",
      "shipping_methods.*",
      "shipping_methods.tax_lines.*",
      "shipping_methods.adjustments.*",
      "payment_collections.status",
    ]) {
      expect(CD_ORDER_FIELDS).toContain(f)
    }
    expect(CD_ORDER_FIELDS.filter((f) => f.startsWith("*"))).toEqual([])
  })

  it("oorzaak RC-7: zonder is_tax_inclusive rekent Medusa € 21,41, met de vlag € 18,90", () => {
    expect(roundMoney(medusaTotaal(false).total)).toBe(21.41)
    const goed = medusaTotaal(true)
    expect(roundMoney(goed.total)).toBe(18.9)
    expect(roundMoney(goed.tax_total)).toBe(3.28)
  })

  it("RC-7 gaat naar ChannelDock als € 18,90 met regelprijs € 11,95", () => {
    const t = medusaTotaal(true)
    const p = toCdPayload(toCdOrder(rc7(t.total, t.shipping_total)))
    expect(p.price_total).toBe(18.9)
    expect(p.price_currency).toBe("EUR")
    expect(p.seq_order_id).toBe("RC-7")
    expect(p.order_products).toEqual([{ ean: "8720648987014", quantity: 1, price: 11.95 }])
  })

  it("rondt af op centen", () => {
    expect(roundMoney(21.4095)).toBe(21.41)
    expect(roundMoney(18.899999999)).toBe(18.9)
    expect(roundMoney(null)).toBe(0)
    expect(roundMoney("abc")).toBe(0)
    expect(toCdOrder(rc7(18.899999999, 6.95)).total).toBe(18.9)
  })
})
