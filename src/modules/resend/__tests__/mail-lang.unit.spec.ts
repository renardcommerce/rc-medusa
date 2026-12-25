import { marketPath, mailMarket } from "../../../lib/mail-config"
import { deliveryTimeIn, mailTexts } from "../mail-texts"
import { orderPlacedMail, passwordResetMail, shipmentCreatedMail } from "../templates"

const order = {
  display_id: 1001,
  first_name: "Jean",
  items: [{ title: "CAT8 plat 2 m", quantity: 2, total: 43.9 }],
  item_total: 43.9,
  shipping_total: 6.95,
  discount_total: 1.5,
  tax_total: 7.62,
  total: 49.35,
  currency_code: "eur",
  delivery_time: "2 tot 4 werkdagen",
  shipping_address: { first_name: "Jean", address_1: "Rue 1", postal_code: "1000", city: "Bruxelles", country_code: "be" },
  order_url: "https://rcchoice.nl/fr/account/orders/details/order_1",
  returns_url: "https://rcchoice.nl/fr/content/retourneren",
}
const NEDERLANDS = /bestelling|Verzending|Subtotaal|Totaal \(|btw|bedenktijd|werkdagen|Vragen|Hoi|handelsnaam|België|wachtwoord|pakket/

describe("klantmails in de taal van de klant", () => {
  it("elke taal heeft elke tekst", () => {
    const keys = Object.keys(mailTexts("nl")).sort()
    for (const lang of ["fr", "en", "de"]) expect(Object.keys(mailTexts(lang)).sort()).toEqual(keys)
  })

  it("onbekende taal wordt Nederlands", () => {
    for (const raw of [undefined, null, "", "es", "FR", 1, { a: 1 }]) expect(mailTexts(raw)).toBe(mailTexts("nl"))
  })

  it.each(["fr", "en", "de"] as const)("%s: geen Nederlandse woorden in de drie klantmails", (lang) => {
    const mails = [
      orderPlacedMail({ ...order, lang }),
      orderPlacedMail({ lang }),
      shipmentCreatedMail({ lang, display_id: 7, first_name: "Jean", tracking_numbers: ["3S"], tracking_urls: ["https://postnl.nl/3S"], order_url: order.order_url }),
      passwordResetMail({ lang, reset_url: `https://rcchoice.nl/${lang}/x?token=abc` }),
    ]
    for (const m of mails) {
      const zichtbaar = m.html.replace(/href="[^"]*"/g, "")
      expect(m.subject).not.toMatch(NEDERLANDS)
      expect(zichtbaar).not.toMatch(NEDERLANDS)
      expect(m.text.replace(/https?:\S+/g, "")).not.toMatch(NEDERLANDS)
      expect(m.html).toContain(`<html lang="${lang}">`)
    }
  })

  it("Frans: bedragen, levertijd en land", () => {
    const m = orderPlacedMail({ ...order, lang: "fr" })
    expect(m.subject).toBe("Merci pour votre commande #1001")
    expect(m.text.replace(/\s/g, " ")).toContain("Total (TVA incl.) : 49,35 €")
    expect(m.html).toContain("2 à 4 jours ouvrables")
    expect(m.html).toContain("Belgique")
  })

  it("Engels: bedragen en levertijd", () => {
    const m = orderPlacedMail({ ...order, lang: "en" })
    expect(m.text).toContain("Total (incl. VAT): €49.35")
    expect(m.html).toContain("2 to 4 working days")
  })

  it("Duits: bedragen, levertijd en land", () => {
    const m = orderPlacedMail({ ...order, lang: "de" })
    expect(m.subject).toBe("Vielen Dank für Ihre Bestellung #1001")
    expect(m.text.replace(/\s/g, " ")).toContain("Gesamt (inkl. MwSt.): 49,35 €")
    expect(m.html).toContain("Die Lieferzeit beträgt 2 bis 4 Werktage.")
    expect(m.html).toContain("Belgien")
  })

  it("levertijd in een onbekende vorm valt weg in plaats van Nederlands te blijven", () => {
    expect(deliveryTimeIn("morgen in huis", "fr")).toBeNull()
    expect(deliveryTimeIn("morgen in huis", "nl")).toBe("morgen in huis")
  })

  it("escapet klantinvoer in elke taal", () => {
    for (const lang of ["nl", "fr", "en", "de"] as const) expect(orderPlacedMail({ lang, first_name: "<b>x</b>" }).html).not.toContain("<b>x</b>")
  })

  it("links: /fr, /en en /de uit de bestelling, anders het land", () => {
    expect(marketPath({ market: "fr" }, "be")).toBe("fr")
    expect(marketPath({ market: "en" }, "nl")).toBe("en")
    expect(marketPath({ market: "de" }, "be")).toBe("de")
    expect(marketPath({ market: "be" }, "be")).toBe("be")
    expect(marketPath({ market: "../x" }, "be")).toBe("be")
    expect(marketPath(null, "nl")).toBe("nl")
    expect(mailMarket(undefined)).toBe("nl")
  })
})
