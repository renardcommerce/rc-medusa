// Geheimen voor JWT en cookies. In productie verplicht: ontbreekt er een (of is
// het de ontwikkelwaarde), dan start de backend niet, in plaats van stil met
// een bekende standaardwaarde te draaien. Lokaal en in CI blijft de
// ontwikkelwaarde werken.
export const DEV_SECRET = "supersecret"

export function requiredSecret(
  name: string,
  env: Record<string, string | undefined> = process.env
): string {
  const value = env[name]?.trim()
  if (env.NODE_ENV === "production" && (!value || value === DEV_SECRET)) {
    throw new Error(
      `${name} ontbreekt in productie. Zet hem in Coolify → rc-medusa → Environment Variables.`
    )
  }
  return value || DEV_SECRET
}
