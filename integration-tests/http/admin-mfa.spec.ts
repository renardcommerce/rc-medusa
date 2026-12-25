import { createHmac } from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import { createUserAccountWorkflow } from "@medusajs/medusa/core-flows"

jest.setTimeout(120 * 1000)

/** Code uit een authenticator-app (RFC 6238). `stap` 1 = de volgende halve minuut. */
function totp(secret: string, stap = 0): string {
  const bits = [...secret].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("")
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const teller = Buffer.alloc(8)
  teller.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + stap))
  const h = createHmac("sha1", key).update(teller).digest()
  const o = h[19] & 15
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0")
}

// Bewijst de hele route uit docs/ADMIN-MFA.md: zonder dit kan R zichzelf buitensluiten.
medusaIntegrationTestRunner({
  env: { AUTH_MFA_ENCRYPTION_KEY: "alleen-voor-de-test" },
  testSuite: ({ api, getContainer }) => {
    const password = "Test-wachtwoord-123!"
    const vraag = (method: string, url: string, data?: object, headers = {}) =>
      api.request({ method, url, data, headers, validateStatus: () => true })
    const bearer = (t: string) => ({ authorization: `Bearer ${t}` })
    const cookieVan = (r: any) => (r.headers["set-cookie"] ?? []).join("\n") as string

    async function admin(email: string) {
      const container = getContainer()
      const reg = await vraag("POST", "/auth/user/emailpass/register", { email, password })
      const identity = JSON.parse(Buffer.from(reg.data.token.split(".")[1], "base64url").toString()).auth_identity_id
      expect(await container.resolve(Modules.AUTH).retrieveAuthIdentity(identity)).toBeTruthy()
      await createUserAccountWorkflow(container).run({ input: { authIdentityId: identity, userData: { email } } })
      return (await vraag("POST", "/auth/user/emailpass", { email, password })).data.token as string
    }

    describe("Admin: tweestapsverificatie en sessie", () => {
      it("aanzetten, inloggen met code, inloggen met herstelcode, uitzetten", async () => {
        const email = "mfa@example.test"
        const token = await admin(email)

        const start = await vraag("POST", "/auth/mfa/factors", { provider: "totp" }, bearer(token))
        expect(start.status).toBe(200)
        expect(decodeURIComponent(start.data.otpauth_url)).toContain("RC Choice admin")
        const factor = start.data.mfa_factor.id
        const secret = start.data.secret

        const aan = await vraag("POST", `/auth/mfa/factors/${factor}/verify`, { code: totp(secret) }, bearer(token))
        expect(aan.status).toBe(200)
        expect(aan.data.recovery_codes).toHaveLength(10)
        expect((await vraag("GET", "/admin/users/me", undefined, bearer(aan.data.token))).status).toBe(200)

        // Alleen het wachtwoord is niet meer genoeg; een oude token ook niet.
        expect((await vraag("GET", "/admin/users/me", undefined, bearer(token))).status).toBe(401)
        const half = (await vraag("POST", "/auth/user/emailpass", { email, password })).data
        expect(half.mfa_required).toBe(true)
        expect((await vraag("GET", "/admin/users/me", undefined, bearer(half.token))).status).toBe(401)

        const check = (l: any, method: string, code: string) =>
          vraag("POST", `/auth/mfa/challenges/${l.mfa_challenge.id}/verify`, { method, code }, bearer(l.token))
        const verkeerd = totp(secret, 1) === "000000" ? "111111" : "000000"
        expect((await check(half, "totp", verkeerd)).status).toBeGreaterThanOrEqual(400)
        // Een code werkt maar één keer, daarom hier die van de volgende halve minuut.
        const vol = await check(half, "totp", totp(secret, 1))
        expect(vol.status).toBe(200)
        expect((await vraag("GET", "/admin/users/me", undefined, bearer(vol.data.token))).status).toBe(200)

        // Telefoon kwijt: een herstelcode werkt, en maar één keer.
        const nood = aan.data.recovery_codes[0]
        const weer = (await vraag("POST", "/auth/user/emailpass", { email, password })).data
        const metNood = await check(weer, "recovery_code", nood)
        expect(metNood.status).toBe(200)
        const nogmaals = (await vraag("POST", "/auth/user/emailpass", { email, password })).data
        expect((await check(nogmaals, "recovery_code", nood)).status).toBeGreaterThanOrEqual(400)

        // Uitzetten kan niet zonder code.
        const h = bearer(metNood.data.token)
        expect((await vraag("DELETE", `/auth/mfa/factors/${factor}`, {}, h)).status).toBeGreaterThanOrEqual(400)
        const uit = await vraag("DELETE", `/auth/mfa/factors/${factor}`, { method: "recovery_code", code: aan.data.recovery_codes[1] }, h)
        expect(uit.status).toBe(200)
        expect((await vraag("POST", "/auth/user/emailpass", { email, password })).data.mfa_required).toBeUndefined()
      })

      it("sessiecookie: HttpOnly, SameSite=Strict, 10 uur, en uitloggen maakt hem ongeldig", async () => {
        const token = await admin("sessie@example.test")
        const r = await vraag("POST", "/auth/session", {}, bearer(token))
        const cookie = cookieVan(r)
        expect(cookie).toMatch(/HttpOnly/i)
        expect(cookie).toMatch(/SameSite=Strict/i)
        const uren = (Date.parse(cookie.match(/Expires=([^;]+)/i)![1]) - Date.now()) / 3_600_000
        expect(uren).toBeGreaterThan(9.9)
        expect(uren).toBeLessThanOrEqual(10.01)

        const h = { cookie: cookie.split(";")[0] }
        expect((await vraag("GET", "/admin/users/me", undefined, h)).status).toBe(200)
        await vraag("DELETE", "/auth/session", undefined, h)
        expect((await vraag("GET", "/admin/users/me", undefined, h)).status).toBe(401)
      })
    })
  },
})
