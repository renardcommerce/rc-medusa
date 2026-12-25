import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

/** Hoe lang een inlog in de admin maximaal geldig is: 10 uur. */
export const ADMIN_SESSION_MS = 10 * 60 * 60 * 1000

/**
 * De cookie in de browser verloopt na 10 uur, maar op de server schuift het einde van
 * de sessie bij elk verzoek op. Een gestolen cookie zou dus geldig blijven zolang iemand
 * hem gebruikt. `iat` is het moment van inloggen (seconden), door Medusa in de sessie gezet.
 */
export function sessieVerlopen(iat: unknown, now = Date.now()): boolean {
  return typeof iat !== "number" || now - iat * 1000 >= ADMIN_SESSION_MS
}

export function adminSessieGrens(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const session = (req as any).session
  // Zonder sessie (niet ingelogd, of een API-sleutel) beslist Medusa zelf.
  if (!session?.auth_context || !sessieVerlopen(session.auth_context.iat)) return next()
  const klaar = () => res.status(401).json({ message: "Unauthorized" })
  return session.destroy(klaar)
}
