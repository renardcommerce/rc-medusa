import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { readChannelDockConfig } from "../modules/channeldock/config"
import { handleOrderPlaced, runStockSync } from "../modules/channeldock/handlers"
import { META_CD_ORDER_ID } from "../modules/channeldock/logic"
import { getChannelDockClient } from "../modules/channeldock/runtime"

// Elke 15 min: (1) betaalde orders van de laatste 7 dagen die nog niet in ChannelDock staan
// alsnog doorzetten (vangnet voor gemiste/mislukte events, idempotent);
// (2) webshopvoorraad alleen verlagen (nooit aanvullen) als CHANNELDOCK_STOCK_SYNC=true. Uit zolang CHANNELDOCK_ENABLED != true.
export default async function channelDockSync(container: MedusaContainer) {
  const client = getChannelDockClient(container)
  if (!client) return
  const cfg = readChannelDockConfig()
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const since = new Date(Date.now() - 7 * 864e5)
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "status", "metadata"],
    filters: { created_at: { $gte: since } },
    pagination: { take: 500 },
  })
  for (const o of orders as any[]) {
    if (o.status === "canceled" || o.metadata?.[META_CD_ORDER_ID]) continue
    try {
      const r = await handleOrderPlaced(container, o.id, client)
      if (r.action !== "skipped") logger.info(`[channeldock] vangnet ${o.id}: ${JSON.stringify(r)}`)
    } catch (e: any) {
      logger.error(`[channeldock] vangnet ${o.id} mislukt: ${e?.message ?? e}`)
    }
  }

  if (cfg.stockSyncEnabled) {
    try {
      const r = await runStockSync(container, client, { cdLocation: cfg.stockLocationName, medusaLocation: cfg.medusaLocationName, buffer: cfg.stockBuffer, apply: true })
      const blocked = (r as { blocked?: string }).blocked
      if (blocked) logger.error(`[channeldock] voorraad NIET bijgewerkt: ${blocked}`)
      else logger.info(`[channeldock] voorraad: ${r.changes.length} verlaagd, ${r.missing.length} niet in ChannelDock${r.missing.length ? ` (${r.missing.slice(0, 10).join(", ")})` : ""}`)
    } catch (e: any) {
      logger.error(`[channeldock] voorraadsync mislukt, niets gewijzigd: ${e?.message ?? e}`)
    }
  }
}

export const config = { name: "channeldock-sync", schedule: "*/15 * * * *" }
