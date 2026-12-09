import { DEV_SECRET, requiredSecret } from "../../../config-secrets"

describe("requiredSecret", () => {
  it("geeft de waarde terug als hij gezet is", () => {
    expect(requiredSecret("JWT_SECRET", { NODE_ENV: "production", JWT_SECRET: "x1" })).toBe("x1")
  })

  it("stopt in productie als het geheim ontbreekt of de ontwikkelwaarde is", () => {
    expect(() => requiredSecret("JWT_SECRET", { NODE_ENV: "production" })).toThrow(/JWT_SECRET/)
    expect(() => requiredSecret("COOKIE_SECRET", { NODE_ENV: "production", COOKIE_SECRET: " " })).toThrow()
    expect(() =>
      requiredSecret("COOKIE_SECRET", { NODE_ENV: "production", COOKIE_SECRET: DEV_SECRET })
    ).toThrow()
  })

  it("valt buiten productie terug op de ontwikkelwaarde", () => {
    expect(requiredSecret("JWT_SECRET", { NODE_ENV: "development" })).toBe(DEV_SECRET)
    expect(requiredSecret("JWT_SECRET", { NODE_ENV: "test" })).toBe(DEV_SECRET)
  })
})
