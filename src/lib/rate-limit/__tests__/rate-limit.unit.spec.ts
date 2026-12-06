import { checkAuthRequest, clientIp, FixedWindowLimiter, normalizeEmail, readAuthRateConfig, ruleSetFor } from "../index"

const cfg = readAuthRateConfig({} as any)
const login = (l: FixedWindowLimiter, email: string | null, ip = "1.1.1.1", now = 0, path = "/auth/customer/emailpass") =>
  checkAuthRequest(l, cfg, { path, ip, email }, now)

describe("auth rate-limit", () => {
  it("standaard aan met 10 inlogpogingen per e-mail per 15 min", () => {
    const l = new FixedWindowLimiter()
    for (let i = 0; i < 10; i++) expect(login(l, "a@x.nl")!.allowed).toBe(true)
    const d = login(l, "a@x.nl")!
    expect(d.allowed).toBe(false)
    expect(d.retryAfterSec).toBe(900)
    // ander adres via zelfde IP (storefront-server) gaat gewoon door
    expect(login(l, "b@x.nl")!.allowed).toBe(true)
  })

  it("na het venster weer toegestaan", () => {
    const l = new FixedWindowLimiter()
    for (let i = 0; i < 11; i++) login(l, "a@x.nl", "1.1.1.1", 0)
    expect(login(l, "a@x.nl", "1.1.1.1", 15 * 60_000)!.allowed).toBe(true)
  })

  it("per IP ruimer (300), maar wel begrensd: password spraying", () => {
    const l = new FixedWindowLimiter()
    for (let i = 0; i < 300; i++) expect(login(l, `u${i}@x.nl`, "9.9.9.9")!.allowed).toBe(true)
    expect(login(l, "nieuw@x.nl", "9.9.9.9")!.allowed).toBe(false)
    expect(login(l, "nieuw@x.nl", "8.8.8.8")!.allowed).toBe(true)
  })

  it("reset: 3 per e-mail per uur; klant en admin apart geteld", () => {
    const l = new FixedWindowLimiter()
    const reset = (scope: string) => checkAuthRequest(l, cfg, { path: `/auth/${scope}/emailpass/reset-password`, ip: "1.1.1.1", email: "a@x.nl" }, 0)!
    for (let i = 0; i < 3; i++) expect(reset("customer").allowed).toBe(true)
    expect(reset("customer").allowed).toBe(false)
    expect(reset("user").allowed).toBe(true)
  })

  it("e-mail hoofdletterongevoelig; andere routes en uit-schakelaar ongemoeid", () => {
    const l = new FixedWindowLimiter()
    for (let i = 0; i < 10; i++) login(l, normalizeEmail(i % 2 ? "A@X.nl " : "a@x.nl"))
    expect(login(l, "a@x.nl")!.allowed).toBe(false)
    expect(checkAuthRequest(l, cfg, { path: "/auth/session", ip: "1", email: "a@x.nl" })).toBeNull()
    const off = readAuthRateConfig({ AUTH_RATE_LIMIT: "false" } as any)
    expect(checkAuthRequest(l, off, { path: "/auth/customer/emailpass", ip: "1", email: "a@x.nl" })).toBeNull()
  })

  it("routes en IP-bepaling", () => {
    expect(ruleSetFor("/auth/customer/emailpass")).toBe("login")
    expect(ruleSetFor("/auth/customer/emailpass/register")).toBe("login")
    expect(ruleSetFor("/auth/user/emailpass/reset-password?x=1")).toBe("reset")
    expect(ruleSetFor("/auth/customer/emailpass/update")).toBeNull()
    expect(clientIp("6.6.6.6, 10.0.0.1, 203.0.113.5")).toBe("203.0.113.5")
    expect(clientIp(undefined, "127.0.0.1")).toBe("127.0.0.1")
    expect(normalizeEmail(5)).toBeNull()
  })

  it("geheugen blijft begrensd bij veel sleutels", () => {
    const l = new FixedWindowLimiter(100)
    for (let i = 0; i < 1000; i++) l.hit(`k${i}`, { windowMs: 60_000, max: 1 }, 0)
    expect((l as any).hits.size).toBeLessThanOrEqual(101)
  })
})
