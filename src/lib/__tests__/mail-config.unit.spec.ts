import { countryPath, returnsUrl, shopUrl } from "../mail-config"

describe("mail-config links", () => {
  it("bouwt shop- en retourlinks per land, valt terug op nl", () => {
    expect(shopUrl("BE")).toMatch(/\/be$/)
    expect(returnsUrl("nl")).toMatch(/\/nl\/content\/retourneren$/)
    expect(countryPath("../x")).toBe("nl")
    expect(returnsUrl(null)).toMatch(/\/nl\/content\/retourneren$/)
  })
})
