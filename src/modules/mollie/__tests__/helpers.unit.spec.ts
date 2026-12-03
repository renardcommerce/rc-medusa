import {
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
