import { checkAuthRequest, clientIp, FixedWindowLimiter, isFailedLogin, normalizeEmail, readAuthRateConfig, ruleSetFor } from "../index"

const cfg = readAuthRateConfig({} as any)
const login = (l: FixedWindowLimiter, email: string | null, ip = "1.1.1.1", now = 0, path = "/auth/customer/emailpass") =>
  checkAuthRequest(l, cfg, { path, ip, email }, now)

describe("auth rate-limit", () => {
  it("standaard aan met 5 mislukte logins per e-mail per 15 min", () => {
    const l = new FixedWindowLimiter()
    for (let i = 0; i < 5; i++) expect(login(l, "a@x.nl")!.allowed).toBe(true)
    const d = login(l, "a@x.nl")!
    expect(d.allowed).toBe(false)
    expect(d.retryAfterSec).toBe(900)
    // ander adres via zelfde IP (storefront-server) gaat gewoon door
    expect(login(l, "b@x.nl")!.allowed).toBe(true)
  })

  it("na het venster weer toegestaan", () => {
    const l = new FixedWindowLimiter()
    for (let i = 0; i < 6; i++) login(l, "a@x.nl", "1.1.1.1", 0)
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
    for (let i = 0; i < 5; i++) login(l, normalizeEmail(i % 2 ? "A@X.nl " : "a@x.nl"))
    expect(login(l, "a@x.nl")!.allowed).toBe(false)
    expect(checkAuthRequest(l, cfg, { path: "/auth/session", ip: "1", email: "a@x.nl" })).toBeNull()
    const off = readAuthRateConfig({ AUTH_RATE_LIMIT: "false" } as any)
    expect(checkAuthRequest(l, off, { path: "/auth/customer/emailpass", ip: "1", email: "a@x.nl" })).toBeNull()
  })

  it("routes en IP-bepaling", () => {
    expect(ruleSetFor("/auth/customer/emailpass")).toBe("login")
    expect(ruleSetFor("/auth/customer/emailpass/register")).toBe("register")
    expect(ruleSetFor("/auth/user/emailpass/reset-password?x=1")).toBe("reset")
    expect(ruleSetFor("/auth/customer/emailpass/update")).toBeNull()
    expect(ruleSetFor("/auth/session")).toBeNull()
    expect(ruleSetFor("/auth/mfa/factors")).toBeNull()
    expect(clientIp("6.6.6.6, 10.0.0.1, 203.0.113.5")).toBe("203.0.113.5")
    expect(clientIp(undefined, "127.0.0.1")).toBe("127.0.0.1")
    expect(normalizeEmail(5)).toBeNull()
  })

  it("gelukte logins tellen niet mee, ook niet per IP", () => {
    const l = new FixedWindowLimiter()
    for (let i = 0; i < 400; i++) {
      const d = login(l, "a@x.nl")!
      expect(d.allowed).toBe(true)
      d.undo!()
    }
    for (let i = 0; i < 5; i++) expect(login(l, "a@x.nl")!.allowed).toBe(true)
    expect(login(l, "a@x.nl")!.allowed).toBe(false)
  })

  it("een gelukte login wist eerdere mislukte pogingen niet", () => {
    const l = new FixedWindowLimiter()
    for (let i = 0; i < 4; i++) login(l, "a@x.nl")
    login(l, "a@x.nl")!.undo!()
    expect(login(l, "a@x.nl")!.allowed).toBe(true)
    expect(login(l, "a@x.nl")!.allowed).toBe(false)
  })

  it("veel pogingen tegelijk omzeilen de limiet niet: tellen gebeurt vooraf", () => {
    const l = new FixedWindowLimiter()
    const tegelijk = Array.from({ length: 50 }, () => login(l, "a@x.nl")!)
    expect(tegelijk.filter((d) => d.allowed)).toHaveLength(5)
    // geweigerde verzoeken kunnen niets terugdraaien
    expect(tegelijk.filter((d) => !d.allowed).every((d) => d.undo === undefined)).toBe(true)
  })

  it("terugdraaien werkt één keer, en niet meer in een nieuw venster", () => {
    const l = new FixedWindowLimiter()
    const d = login(l, "a@x.nl")!
    for (let i = 0; i < 4; i++) login(l, "a@x.nl")
    d.undo!()
    d.undo!()
    expect(login(l, "a@x.nl")!.allowed).toBe(true)
    expect(login(l, "a@x.nl")!.allowed).toBe(false)

    const oud = login(l, "b@x.nl", "1.1.1.1", 0)!
    const later = 15 * 60_000
    for (let i = 0; i < 5; i++) login(l, "b@x.nl", "1.1.1.1", later)
    oud.undo!()
    expect(login(l, "b@x.nl", "1.1.1.1", later)!.allowed).toBe(false)
  })

  it("registreren en resetten tellen altijd, en eten geen inlogpogingen op", () => {
    const l = new FixedWindowLimiter()
    const reg = () => login(l, "a@x.nl", "1.1.1.1", 0, "/auth/customer/emailpass/register")!
    for (let i = 0; i < 10; i++) {
      const d = reg()
      expect(d.allowed).toBe(true)
      expect(d.undo).toBeUndefined()
    }
    expect(reg().allowed).toBe(false)
    expect(login(l, "a@x.nl")!.allowed).toBe(true)
    expect(login(l, "a@x.nl", "1.1.1.1", 0, "/auth/customer/emailpass/reset-password")!.undo).toBeUndefined()
  })

  it("mislukt is 4xx; gelukt (2xx) en een storing (5xx) niet", () => {
    expect([400, 401, 404].every(isFailedLogin)).toBe(true)
    expect([200, 201, 302, 500, 503].some(isFailedLogin)).toBe(false)
  })

  it("een andere schrijfwijze van het pad telt op dezelfde teller", () => {
    const l = new FixedWindowLimiter()
    const paden = ["/auth/user/emailpass", "/AUTH/user/emailpass", "/auth/%75ser/emailpass", "/auth/user/emailpass/", "/auth/user/email%70ass?x=1"]
    for (const p of paden) expect(login(l, "a@x.nl", "1.1.1.1", 0, p)!.allowed).toBe(true)
    for (const p of paden) expect(login(l, "a@x.nl", "1.1.1.1", 0, p)!.allowed).toBe(false)
    expect(ruleSetFor("/auth/%zz/emailpass")).toBeNull()
  })

  it("geheugen blijft begrensd bij veel sleutels", () => {
    const l = new FixedWindowLimiter(100)
    for (let i = 0; i < 1000; i++) l.hit(`k${i}`, { windowMs: 60_000, max: 1 }, 0)
    expect((l as any).hits.size).toBeLessThanOrEqual(101)
  })
})
