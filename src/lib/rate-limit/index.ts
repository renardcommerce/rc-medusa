// Eenvoudige fixed-window rate-limiter voor de inlog- en resetroutes.
// Geheugen per container (rc-medusa draait als één container); na een deploy
// begint de telling opnieuw, wat voor brute-force-bescherming volstaat.

export type Rule = { windowMs: number; max: number }
export type Decision = { allowed: boolean; retryAfterSec: number; remaining: number }

export class FixedWindowLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>()
  constructor(private readonly maxKeys = 50_000) {}

  hit(key: string, rule: Rule, now = Date.now()): Decision {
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
    }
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
      perEmail: { windowMs: 15 * MIN, max: int(env.AUTH_RATE_LIMIT_LOGIN_PER_EMAIL, 10) },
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

/** Welke regelset hoort bij dit pad, of null (geen limiet). */
export function ruleSetFor(path: string): "login" | "reset" | null {
  const p = path.split("?")[0].replace(/\/+$/, "")
  if (/^\/auth\/(customer|user)\/emailpass\/reset-password$/.test(p)) return "reset"
  if (/^\/auth\/(customer|user)\/emailpass(\/register)?$/.test(p)) return "login"
  return null
}

export type CheckInput = { path: string; ip: string; email: string | null }

/** Beslissing voor één verzoek; telt zowel per IP als per e-mail (beide moeten passen). */
export function checkAuthRequest(
  limiter: FixedWindowLimiter,
  cfg: AuthRateConfig,
  input: CheckInput,
  now = Date.now()
): Decision | null {
  if (!cfg.enabled) return null
  const set = ruleSetFor(input.path)
  if (!set) return null
  const rules = cfg[set]
  const scope = input.path.includes("/auth/user/") ? "user" : "customer"
  const byIp = limiter.hit(`${set}:${scope}:ip:${input.ip}`, rules.perIp, now)
  const byEmail = input.email
    ? limiter.hit(`${set}:${scope}:email:${input.email}`, rules.perEmail, now)
    : null
  const blocked = [byIp, byEmail].filter((d): d is Decision => !!d && !d.allowed)
  if (blocked.length) {
    return { allowed: false, remaining: 0, retryAfterSec: Math.max(...blocked.map((d) => d.retryAfterSec)) }
  }
  return { allowed: true, remaining: Math.min(byIp.remaining, byEmail?.remaining ?? Infinity), retryAfterSec: 0 }
}
