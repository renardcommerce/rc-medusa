import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createPromotionsWorkflow } from "@medusajs/medusa/core-flows"

import { STAFFELS, staffelLabel, staffelPromotionInput } from "../lib/staffelkorting"

/**
 * Staffelkorting zoals op bol (zie src/lib/staffelkorting.ts).
 * Maakt 3 automatische promoties aan (codes STAFFEL-2/4/8). Idempotent:
 * bestaande codes worden overgeslagen.
 *
 * Standaard DRY-RUN (toont alleen wat er zou gebeuren).
 *   npx medusa exec ./src/scripts/staffelkorting.ts            # dry-run
 *   npx medusa exec ./src/scripts/staffelkorting.ts apply      # echt aanmaken
 *
 * Terugdraaien: in de admin onder Promoties de drie STAFFEL-codes op
 * "inactief" zetten (of verwijderen).
 */
export default async function staffelkorting({ container, args }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const apply = (args ?? []).includes("apply")
  const promotionService = container.resolve(Modules.PROMOTION)

  const existing = await promotionService.listPromotions({ code: STAFFELS.map((s) => s.code) })
  const existingCodes = new Set(existing.map((p) => p.code))
  const toCreate = STAFFELS.filter((s) => !existingCodes.has(s.code))

  for (const s of STAFFELS) {
    const status = existingCodes.has(s.code) ? "BESTAAT AL" : apply ? "AANMAKEN  " : "ZOU MAKEN "
    logger.info(`${status} ${s.code}: ${staffelLabel(s)} per product −${s.percentage}%`)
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
