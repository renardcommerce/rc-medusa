import { ORDER_MAIL_FIELDS, orderMailItemTitle, orderMailItems, orderMailTotals } from "../order-mail"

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

  it("productnaam niet dubbel; variant alleen als die iets zegt", () => {
    const naam = "Mini HDMI naar HDMI Kabel - 3 Meter"
    expect(orderMailItemTitle({ title: naam, product_title: naam, variant_title: "Standaard" })).toBe(naam)
    expect(orderMailItemTitle({ title: naam, product_title: naam, variant_title: naam })).toBe(naam)
    expect(orderMailItemTitle({ title: naam, product_title: naam, variant_title: null })).toBe(naam)
    expect(orderMailItemTitle({ title: "USB-C kabel", product_title: "USB-C kabel", variant_title: "2 m" })).toBe("USB-C kabel (2 m)")
    expect(orderMailItemTitle({ title: "Los artikel" })).toBe("Los artikel")
  })

  it("aantal uit detail als quantity ontbreekt (was altijd '1×')", () => {
    const [row] = orderMailItems([
      { product_title: "Mini HDMI 3 m", title: "Mini HDMI 3 m", variant_title: "Standaard", detail: { quantity: 2 }, total: 36.384 },
    ])
    expect(row).toEqual({ title: "Mini HDMI 3 m", quantity: 2, total: 36.384 })
  })

  it("BigNumber-achtige waarden worden getallen", () => {
    const [row] = orderMailItems([
      { product_title: "Kabel", title: "Kabel", variant_title: "2 m", quantity: { value: "3", precision: 20 }, total: { numeric: 50.85 } },
    ])
    expect(row).toEqual({ title: "Kabel (2 m)", quantity: 3, total: 50.85 })
    expect(
      orderMailTotals({ item_total: "18.95", shipping_total: 6.95, total: { value: "25.9" }, tax_total: null })
    ).toEqual({ item_total: 18.95, shipping_total: 6.95, discount_total: null, tax_total: null, total: 25.9 })
  })
})
