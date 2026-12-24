import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

jest.setTimeout(120 * 1000)

// Alleen MISLUKTE logins tellen mee (max 5 per e-mailadres per 15 minuten).
// Hier tegen de echte Medusa-routes: de unittests weten niet welke statuscode Medusa geeft.
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ api }) => {
    const goed = "Test-wachtwoord-123!"
    const post = (path: string, body: object) => api.post(path, body, { validateStatus: () => true })
    const login = (actor: string, email: string, password: string) =>
      post(`/auth/${actor}/emailpass`, { email, password })

    describe("Loginlimiet", () => {
      it.each(["customer", "user"])("%s: gelukte logins tellen niet, na 5 foute gaat de deur dicht", async (actor) => {
        const email = `limiet-${actor}@example.test`
        const reg = await post(`/auth/${actor}/emailpass/register`, { email, password: goed })
        expect(reg.status).toBe(200)

        for (let i = 0; i < 8; i++) expect((await login(actor, email, goed)).status).toBe(200)
        for (let i = 0; i < 5; i++) expect((await login(actor, email, `fout-${i}`)).status).toBe(401)

        // Ook het goede wachtwoord komt er nu niet meer in.
        const dicht = await login(actor, email, goed)
        expect(dicht.status).toBe(429)
        expect(Number(dicht.headers["retry-after"])).toBeGreaterThan(0)

        // Een ander adres merkt er niets van.
        expect((await login(actor, `ander-${actor}@example.test`, "fout")).status).toBe(401)
      })
    })
  },
})
