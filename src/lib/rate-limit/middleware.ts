import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { checkAuthRequest, clientIp, FixedWindowLimiter, isFailedLogin, normalizeEmail, readAuthRateConfig } from "./index"

const limiter = new FixedWindowLimiter()
const config = readAuthRateConfig()

export function authRateLimit(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  // Voorcontrole van de browser; daarmee kan niemand inloggen.
  if (req.method === "OPTIONS") return next()
  const body = (req.body ?? {}) as Record<string, unknown>
  // reset-password gebruikt "identifier", inloggen/registreren "email"
  const email = normalizeEmail(body.email ?? body.identifier)
  const decision = checkAuthRequest(limiter, config, {
    path: req.originalUrl || req.path,
    ip: clientIp(req.headers["x-forwarded-for"], req.socket?.remoteAddress),
    email,
  })
  if (decision && !decision.allowed) {
    res.setHeader("Retry-After", String(decision.retryAfterSec))
    const minutes = Math.ceil(decision.retryAfterSec / 60)
    return res.status(429).json({
      type: "too_many_requests",
      message: `Te veel pogingen. Probeer het over ${minutes} ${minutes === 1 ? "minuut" : "minuten"} opnieuw.`,
    })
  }
  const undo = decision?.undo
  if (undo) {
    // "finish" komt pas als het antwoord echt verstuurd is. Verbreekt iemand de
    // verbinding eerder, dan blijft de poging tellen.
    res.once("finish", () => {
      if (!isFailedLogin(res.statusCode)) undo()
    })
  }
  return next()
}
