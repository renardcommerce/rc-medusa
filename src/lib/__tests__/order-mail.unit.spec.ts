import { ORDER_MAIL_FIELDS, orderMailItems, orderMailTotals } from "../order-mail"

describe("orderbevestiging: velden en regels", () => {
  it("haalt alles op wat Medusa nodig heeft om totalen te berekenen", () => {
    for (const f of [
      "items.*",
      "items.detail.*",
      "items.tax_lines.*",
      "items.adjustments.*",
      "shipping_methods.*",
      "shipping_methods.tax_lines.*",
      "item_total",
      "total",
      "tax_total",
      "discount_total",
    ]) {
      expect(ORDER_MAIL_FIELDS).toContain(f)
    }
  })

  it("gebruikt query.graph-schrijfwijze (geen '*items')", () => {
    expect(ORDER_MAIL_FIELDS.filter((f) => f.startsWith("*"))).toEqual([])
  })

  it("aantal uit detail als quantity ontbreekt (was altijd '1×')", () => {
    const [row] = orderMailItems([
      { product_title: "Mini HDMI 3 m", title: "Standaard", detail: { quantity: 2 }, total: 36.384 },
    ])
    expect(row).toEqual({ title: "Mini HDMI 3 m", quantity: 2, total: 36.384 })
  })

  it("BigNumber-achtige waarden worden getallen", () => {
    const [row] = orderMailItems([
      { product_title: "Kabel", title: "2 m", quantity: { value: "3", precision: 20 }, total: { numeric: 50.85 } },
    ])
    expect(row).toEqual({ title: "Kabel (2 m)", quantity: 3, total: 50.85 })
    expect(
      orderMailTotals({ item_total: "18.95", shipping_total: 6.95, total: { value: "25.9" }, tax_total: null })
    ).toEqual({ item_total: 18.95, shipping_total: 6.95, discount_total: null, tax_total: null, total: 25.9 })
  })
})
