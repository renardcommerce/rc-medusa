import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createPromotionsWorkflow } from "@medusajs/medusa/core-flows"

/**
 * Staffelkorting zoals op bol: per product (winkelwagenregel)
 *   2–3 stuks −4 %, 4–7 stuks −8 %, 8+ stuks −12 %.
 *
 * Maakt 3 automatische promoties aan (codes STAFFEL-2/4/8). De
 * aantal-bereiken sluiten elkaar uit, dus een regel krijgt nooit meer dan één
 * staffel. Idempotent: bestaande codes worden overgeslagen.
 *
 * Standaard DRY-RUN (toont alleen wat er zou gebeuren).
 *   npx medusa exec ./src/scripts/staffelkorting.ts            # dry-run
 *   npx medusa exec ./src/scripts/staffelkorting.ts apply      # echt aanmaken
 *
 * Staat ook gelijk aan TIER_DISCOUNTS in rc-storefront
 * (src/lib/util/tier-discount.ts). Pas die vlag pas aan na test.
 */
export const STAFFELS = [
  { code: "STAFFEL-2", min: 2, maxExclusive: 4, percentage: 4 },
  { code: "STAFFEL-4", min: 4, maxExclusive: 8, percentage: 8 },
  { code: "STAFFEL-8", min: 8, maxExclusive: null as number | null, percentage: 12 },
]

export function staffelPromotionInput(s: (typeof STAFFELS)[number], currency = "eur") {
  const targetRules: { attribute: string; operator: "gte" | "lt"; values: string[] }[] = [
    { attribute: "items.quantity", operator: "gte", values: [String(s.min)] },
  ]
  if (s.maxExclusive) {
    targetRules.push({ attribute: "items.quantity", operator: "lt", values: [String(s.maxExclusive)] })
  }
  return {
    code: s.code,
    type: "standard" as const,
    status: "active" as const,
    is_automatic: true,
    application_method: {
      type: "percentage" as const,
      target_type: "items" as const,
      allocation: "across" as const,
      value: s.percentage,
      currency_code: currency,
      target_rules: targetRules,
    },
    rules: [{ attribute: "currency_code", operator: "eq" as const, values: [currency] }],
  }
}

export default async function staffelkorting({ container, args }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const apply = (args ?? []).includes("apply")
  const promotionService = container.resolve(Modules.PROMOTION)

  const existing = await promotionService.listPromotions({ code: STAFFELS.map((s) => s.code) })
  const existingCodes = new Set(existing.map((p) => p.code))
  const toCreate = STAFFELS.filter((s) => !existingCodes.has(s.code))

  for (const s of STAFFELS) {
    logger.info(
      `${existingCodes.has(s.code) ? "BESTAAT AL" : apply ? "AANMAKEN  " : "ZOU MAKEN "} ${s.code}: ${s.min}${
        s.maxExclusive ? `–${s.maxExclusive - 1}` : "+"
      } stuks per product −${s.percentage}%`
    )
  }

  if (!apply) {
    logger.info('Dry-run: er is niets gewijzigd. Gebruik het argument "apply" om aan te maken.')
    return
  }
  if (!toCreate.length) {
    logger.info("Niets te doen.")
    return
  }
  await createPromotionsWorkflow(container).run({
    input: { promotionsData: toCreate.map((s) => staffelPromotionInput(s)) },
  })
  logger.info(`Aangemaakt: ${toCreate.map((s) => s.code).join(", ")}`)
}
