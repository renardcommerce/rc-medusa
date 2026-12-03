import {
  escapeHtml,
  formatMoney,
  orderPlacedMail,
  passwordResetMail,
  renderTemplate,
  shipmentCreatedMail,
} from "../templates"

describe("Resend-templates (NL)", () => {
  it("escapet HTML", () => {
    expect(escapeHtml(`<script>"x"&'y'`)).toBe("&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;")
  })

  it("formatteert bedragen in euro, NL", () => {
    expect(formatMoney(21.95)).toBe("€ 21,95")
    expect(formatMoney(1234.5)).toBe("€ 1.234,50")
  })

  it("orderbevestiging bevat ordernummer, regels en totaal", () => {
    const m = orderPlacedMail({
      display_id: 1001,
      first_name: "Jan",
      items: [{ title: "CAT8 plat 2 m", quantity: 2, total: 43.9 }],
      item_total: 43.9,
      shipping_total: 0,
      tax_total: 7.62,
      total: 43.9,
      currency_code: "eur",
      shipping_address: { first_name: "Jan", address_1: "Straat 1", postal_code: "1234 AB", city: "Amsterdam", country_code: "nl" },
      order_url: "https://shop.rcchoice.nl/nl/account/orders/details/order_1",
    })
    expect(m.subject).toBe("Bedankt voor je bestelling #1001")
    expect(m.html).toContain("2× CAT8 plat 2 m")
    expect(m.html).toContain("€ 43,90")
    expect(m.html).toContain("1234 AB Amsterdam")
    expect(m.text).toContain("Totaal (incl. btw): € 43,90")
    expect(m.html).not.toContain("Korting")
  })

  it("orderbevestiging escapet klantinvoer", () => {
    const m = orderPlacedMail({ first_name: "<b>x</b>", items: [{ title: "<img src=x>", quantity: 1, total: 1 }] })
    expect(m.html).not.toContain("<b>x</b>")
    expect(m.html).not.toContain("<img src=x>")
  })

  it("verzendbevestiging toont track & trace en negeert javascript-URL's", () => {
    const m = shipmentCreatedMail({
      display_id: 7,
      tracking_numbers: ["3SABC123"],
      tracking_urls: ["javascript:alert(1)", "https://jouw.postnl.nl/track-and-trace/3SABC123"],
    })
    expect(m.subject).toBe("Je bestelling #7 is onderweg")
    expect(m.html).toContain("3SABC123")
    expect(m.html).not.toContain("javascript:")
    expect(m.text).toContain("Volg je pakket: https://jouw.postnl.nl/track-and-trace/3SABC123")
  })

  it("wachtwoord-reset eist een geldige URL", () => {
    expect(() => passwordResetMail({ reset_url: "javascript:alert(1)" })).toThrow()
    const m = passwordResetMail({ reset_url: "https://shop.rcchoice.nl/nl/account/wachtwoord-herstellen?token=abc" })
    expect(m.html).toContain("Nieuw wachtwoord instellen")
  })

  it("renderTemplate kent alleen bekende templates", () => {
    expect(() => renderTemplate("bestaat-niet", {})).toThrow()
    expect(renderTemplate("shipment-created", { display_id: 1 }).subject).toContain("#1")
  })
})
