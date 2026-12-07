import { BigNumber } from "@medusajs/framework/utils"
import {
  amountToNumber,
  buildRedirectUrl,
  extractMolliePaymentId,
  mapMollieStatus,
  mapMollieWebhookAction,
  mollieLocale,
  toMollieAmount,
} from "../helpers"

describe("Mollie helpers", () => {
  it("mapt Mollie-status naar Medusa-sessiestatus", () => {
    expect(mapMollieStatus("paid")).toBe("captured")
    expect(mapMollieStatus("authorized")).toBe("authorized")
    expect(mapMollieStatus("open")).toBe("pending")
    expect(mapMollieStatus("pending")).toBe("pending")
    expect(mapMollieStatus("expired")).toBe("canceled")
    expect(mapMollieStatus("canceled")).toBe("canceled")
    expect(mapMollieStatus("failed")).toBe("error")
    expect(mapMollieStatus(undefined)).toBe("pending")
  })

  it("mapt webhook-acties", () => {
    expect(mapMollieWebhookAction("paid")).toBe("captured")
    expect(mapMollieWebhookAction("failed")).toBe("failed")
    expect(mapMollieWebhookAction("expired")).toBe("canceled")
    expect(mapMollieWebhookAction("weird")).toBe("not_supported")
  })

  it("zet bedragen om naar 2 decimalen", () => {
    expect(toMollieAmount(21.95, "eur")).toEqual({ currency: "EUR", value: "21.95" })
    expect(toMollieAmount("6.9", "eur")).toEqual({ currency: "EUR", value: "6.90" })
    expect(toMollieAmount({ toString: () => "14.949999" }, "eur").value).toBe("14.95")
    expect(() => toMollieAmount(0, "eur")).toThrow()
    expect(() => toMollieAmount("abc", "eur")).toThrow()
  })

  it("zet ook Medusa-bedragobjecten om (bug: '[object Object]' bij annuleren)", () => {
    // Zo geeft Medusa refund.raw_amount door bij annuleren/terugbetalen.
    expect(toMollieAmount({ value: "25.9", precision: 20 }, "eur")).toEqual({
      currency: "EUR",
      value: "25.90",
    })
    expect(toMollieAmount({ value: 10, precision: 20 }, "EUR").value).toBe("10.00")
    expect(toMollieAmount(new BigNumber(18.95), "eur").value).toBe("18.95")
    expect(toMollieAmount(new BigNumber({ value: "6.95", precision: 20 }), "eur").value).toBe("6.95")
    expect(amountToNumber({ toJSON: () => "4.5" })).toBe(4.5)
  })

  it("rondt correct af op centen en valideert de valuta", () => {
    expect(toMollieAmount(1.005, "eur").value).toBe("1.01")
    expect(toMollieAmount(15.661157024793388, "eur").value).toBe("15.66")
    expect(() => toMollieAmount(0.004, "eur")).toThrow(/Ongeldig bedrag/)
    expect(() => toMollieAmount({ foo: 1 }, "eur")).toThrow('Ongeldig bedrag voor Mollie: {"foo":1}')
    expect(() => toMollieAmount(5, undefined)).toThrow(/Ongeldige valuta/)
    expect(() => toMollieAmount(5, "euro")).toThrow(/Ongeldige valuta/)
  })

  it("bouwt een veilige redirect-URL (geen open redirect)", () => {
    expect(buildRedirectUrl("https://shop.rcchoice.nl/", "BE", "cart_01ABC")).toBe(
      "https://shop.rcchoice.nl/be/checkout/mollie?cart_id=cart_01ABC"
    )
    expect(buildRedirectUrl("https://shop.rcchoice.nl", "https://evil.example", "x")).toBe(
      "https://shop.rcchoice.nl/nl/checkout/mollie"
    )
    expect(buildRedirectUrl("https://shop.rcchoice.nl", "nl", "cart_1&next=//evil")).toBe(
      "https://shop.rcchoice.nl/nl/checkout/mollie"
    )
  })

  it("kiest de locale", () => {
    expect(mollieLocale("be")).toBe("nl_BE")
    expect(mollieLocale("nl")).toBe("nl_NL")
    expect(mollieLocale(undefined)).toBe("nl_NL")
  })

  it("leest het betaal-id uit de webhook", () => {
    expect(extractMolliePaymentId({ data: { id: "tr_123" } })).toBe("tr_123")
    expect(extractMolliePaymentId({ data: {}, rawData: Buffer.from("id=tr_456") })).toBe("tr_456")
    expect(extractMolliePaymentId({ data: { id: "evil" }, rawData: "id=nope" })).toBeUndefined()
  })
})
