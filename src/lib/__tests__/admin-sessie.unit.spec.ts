import { adminSessieGrens, ADMIN_SESSION_MS, sessieVerlopen } from "../admin-sessie"

const nu = Date.now()
const iat = (geleden: number) => Math.floor((nu - geleden) / 1000)

describe("adminsessie", () => {
  it("verloopt 10 uur na het inloggen", () => {
    expect(sessieVerlopen(iat(0), nu)).toBe(false)
    expect(sessieVerlopen(iat(ADMIN_SESSION_MS - 60_000), nu)).toBe(false)
    expect(sessieVerlopen(iat(ADMIN_SESSION_MS + 1000), nu)).toBe(true)
  })

  it("zonder inlogmoment geldt de sessie als verlopen", () => {
    expect(sessieVerlopen(undefined, nu)).toBe(true)
  })

  const run = (session: any) => {
    const next = jest.fn()
    const res: any = { status: jest.fn(() => res), json: jest.fn(() => res) }
    adminSessieGrens({ session } as any, res, next)
    return { next, res }
  }

  it("verlopen: sessie weg en 401", () => {
    const destroy = jest.fn((cb: () => void) => cb())
    const { next, res } = run({ auth_context: { iat: iat(ADMIN_SESSION_MS + 60_000) }, destroy })
    expect(destroy).toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(401)
    expect(next).not.toHaveBeenCalled()
  })

  it("geldige sessie, of geen sessie: gewoon door", () => {
    expect(run({ auth_context: { iat: iat(60_000) } }).next).toHaveBeenCalled()
    expect(run({}).next).toHaveBeenCalled()
    expect(run(undefined).next).toHaveBeenCalled()
  })
})
