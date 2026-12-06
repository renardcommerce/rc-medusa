import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HttpChannelDockClient } from "../modules/channeldock/client"
import { readChannelDockConfig } from "../modules/channeldock/config"
import { runStockSync } from "../modules/channeldock/handlers"

/**
 * Handmatige voorraadsync ChannelDock → Medusa (zelfde logica als de job). Standaard DRY-RUN.
 *   npx medusa exec ./src/scripts/channeldock-voorraad.ts          # toont wat er zou veranderen
 *   npx medusa exec ./src/scripts/channeldock-voorraad.ts apply    # schrijft
 * Vereist: CHANNELDOCK_API_KEY/SECRET, en eerst scripts/voorraad-efreight.ts (#10) zodat elke SKU
 * een voorraadniveau op locatie "E-Freight" heeft (de sync werkt alleen bestaande niveaus bij).
 */
export default async function channelDockVoorraad({ container, args }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const cfg = readChannelDockConfig()
  if (!cfg.apiKey || !cfg.apiSecret) throw new Error("CHANNELDOCK_API_KEY/SECRET ontbreken")
  const apply = (args ?? []).includes("apply")
  const client = new HttpChannelDockClient({ apiUrl: cfg.apiUrl, apiKey: cfg.apiKey, apiSecret: cfg.apiSecret })
  const r = await runStockSync(container, client, { cdLocation: cfg.stockLocationName, medusaLocation: cfg.medusaLocationName, buffer: cfg.stockBuffer, apply })
  const blocked = (r as { blocked?: string }).blocked
  if (blocked) {
    logger.error(`[voorraad-cd] noodrem: ${blocked}`)
    return
  }
  for (const c of r.changes) logger.info(`[voorraad-cd] ${apply ? "ZET" : "ZOU ZETTEN"} ${c.sku}: ${c.from} → ${c.to}`)
  if (r.missing.length) logger.warn(`[voorraad-cd] niet in ChannelDock (${cfg.stockLocationName}), niet gewijzigd: ${r.missing.join(", ")}`)
  logger.info(`[voorraad-cd] ${r.changes.length} wijzigingen, ${r.missing.length} onbekend. ${apply ? "Geschreven." : 'Dry-run: voeg "apply" toe om te schrijven.'}`)
}
