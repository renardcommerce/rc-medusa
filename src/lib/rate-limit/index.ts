// Eenvoudige fixed-window rate-limiter voor de inlog- en resetroutes.
// Geheugen per container (rc-medusa draait als één container); na een deploy
// begint de telling opnieuw, wat voor brute-force-bescherming volstaat.

export type Rule = { windowMs: number; max: number }
export type Decision = { allowed: boolean; retryAfterSec: number; remaining: number }
/** Bewijs van één getelde poging, om precies die poging terug te kunnen draaien. */
export type Hit = Decision & { key: string; resetAt: number }

export class FixedWindowLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>()
  constructor(private readonly maxKeys = 50_000) {}

  hit(key: string, rule: Rule, now = Date.now()): Hit {
    let e = this.hits.get(key)
    if (!e || e.resetAt <= now) {
      e = { count: 0, resetAt: now + rule.windowMs }
      this.hits.set(key, e)
      if (this.hits.size > this.maxKeys) this.prune(now)
    }
    e.count++
    const allowed = e.count <= rule.max
    return {
      allowed,
      remaining: Math.max(0, rule.max - e.count),
      retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((e.resetAt - now) / 1000)),
      key,
      resetAt: e.resetAt,
    }
  }

  /** Draait één poging terug. Is het venster intussen voorbij, dan gebeurt er niets. */
  undo(hit: Pick<Hit, "key" | "resetAt">) {
    const e = this.hits.get(hit.key)
    if (e && e.resetAt === hit.resetAt && e.count > 0) e.count--
  }

  private prune(now: number) {
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k)
    // nog steeds te groot (aanval met veel sleutels): oudste helft weg
    if (this.hits.size > this.maxKeys) {
      const drop = Math.floor(this.hits.size / 2)
      let i = 0
      for (const k of this.hits.keys()) { if (i++ >= drop) break; this.hits.delete(k) }
    }
  }
}

export type AuthRateConfig = {
  enabled: boolean
  login: { perEmail: Rule; perIp: Rule }
  register: { perEmail: Rule; perIp: Rule }
  reset: { perEmail: Rule; perIp: Rule }
}

const MIN = 60_000
const int = (v: string | undefined, d: number) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : d
}

/**
 * Standaard AAN. Per IP ruim, omdat inloggen via de storefront vanaf het IP van
 * de storefront-server komt; de echte rem zit per e-mailadres.
 */
export function readAuthRateConfig(env: NodeJS.ProcessEnv = process.env): AuthRateConfig {
  return {
    enabled: env.AUTH_RATE_LIMIT !== "false",
    login: {
      perEmail: { windowMs: 15 * MIN, max: int(env.AUTH_RATE_LIMIT_LOGIN_PER_EMAIL, 5) },
      perIp: { windowMs: 15 * MIN, max: int(env.AUTH_RATE_LIMIT_LOGIN_PER_IP, 300) },
    },
    // Registreren telt apart: anders eet een nieuw account inlogpogingen op.
    register: {
      perEmail: { windowMs: 15 * MIN, max: 10 },
      perIp: { windowMs: 15 * MIN, max: int(env.AUTH_RATE_LIMIT_LOGIN_PER_IP, 300) },
    },
    reset: {
      perEmail: { windowMs: 60 * MIN, max: int(env.AUTH_RATE_LIMIT_RESET_PER_EMAIL, 3) },
      perIp: { windowMs: 60 * MIN, max: int(env.AUTH_RATE_LIMIT_RESET_PER_IP, 50) },
    },
  }
}

/** Client-IP achter één proxy (Traefik): de laatste X-Forwarded-For-waarde is door de proxy gezet. */
export function clientIp(xff: string | string[] | undefined, fallback?: string): string {
  const raw = Array.isArray(xff) ? xff.join(",") : xff || ""
  const parts = raw.split(",").map((s) => s.trim()).filter(Boolean)
  return parts[parts.length - 1] || fallback || "unknown"
}

export function normalizeEmail(v: unknown): string | null {
  if (typeof v !== "string") return null
  const e = v.trim().toLowerCase()
  return e && e.length <= 254 ? e : null
}

/**
 * Zelfde pad, één schrijfwijze. Express negeert hoofdletters en leest %75 als "u":
 * zonder dit gaat /AUTH/user/emailpass wel naar het inloggen, maar langs de limiet.
 */
export function normalizePath(path: string): string {
  let p = path.split("?")[0]
  try {
    p = decodeURIComponent(p)
  } catch {
    // ongeldige codering: Express geeft zelf een 400
  }
  return p.toLowerCase().replace(/\/+$/, "")
}

/** Welke regelset hoort bij dit pad, of null (geen limiet). */
export function ruleSetFor(path: string): "login" | "register" | "reset" | null {
  const p = normalizePath(path)
  if (/^\/auth\/(customer|user)\/emailpass\/reset-password$/.test(p)) return "reset"
  if (/^\/auth\/(customer|user)\/emailpass\/register$/.test(p)) return "register"
  if (/^\/auth\/(customer|user)\/emailpass$/.test(p)) return "login"
  return null
}

/**
 * Mislukt = het verzoek is geweigerd (4xx, bij een fout wachtwoord 401). Een
 * storing bij ons (5xx) is geen foute inlogpoging en mag niemand buitensluiten.
 */
export function isFailedLogin(statusCode: number): boolean {
  return statusCode >= 400 && statusCode < 500
}

export type CheckInput = { path: string; ip: string; email: string | null }

export type AuthDecision = Decision & {
  /**
   * Alleen bij inloggen: haalt deze poging weer van de teller. Aanroepen zodra
   * vaststaat dat het geen mislukte login was. Een tweede aanroep doet niets.
   */
  undo?: () => void
}

/**
 * Beslissing voor één verzoek; telt zowel per IP als per e-mail (beide moeten passen).
 *
 * Bij inloggen tellen alleen mislukte pogingen. De poging telt eerst wél mee en
 * gaat er na een gelukte login weer af. Zo kan iemand de limiet niet omzeilen
 * door veel wachtwoorden tegelijk te proberen voordat het eerste antwoord er is.
 */
export function checkAuthRequest(
  limiter: FixedWindowLimiter,
  cfg: AuthRateConfig,
  input: CheckInput,
  now = Date.now()
): AuthDecision | null {
  if (!cfg.enabled) return null
  const set = ruleSetFor(input.path)
  if (!set) return null
  const rules = cfg[set]
  const scope = normalizePath(input.path).startsWith("/auth/user/") ? "user" : "customer"
  const hits = [limiter.hit(`${set}:${scope}:ip:${input.ip}`, rules.perIp, now)]
  if (input.email) hits.push(limiter.hit(`${set}:${scope}:email:${input.email}`, rules.perEmail, now))
  const blocked = hits.filter((d) => !d.allowed)
  if (blocked.length) {
    return { allowed: false, remaining: 0, retryAfterSec: Math.max(...blocked.map((d) => d.retryAfterSec)) }
  }
  const ok: AuthDecision = { allowed: true, remaining: Math.min(...hits.map((d) => d.remaining)), retryAfterSec: 0 }
  if (set === "login") {
    let done = false
    ok.undo = () => {
      if (done) return
      done = true
      hits.forEach((h) => limiter.undo(h))
    }
  }
  return ok
}
