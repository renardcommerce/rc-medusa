import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { readLowStockConfig, selectLowStock } from "../lib/lage-voorraad"
import { MAILS_ENABLED } from "../lib/mail-config"

// Dagelijks om 07:00 UTC: mail met artikelen onder de drempel (webshopvoorraad op "E-Freight").
// Staat UIT tot LOW_STOCK_ALERT=true. Geen mail als er niets te melden is.
export default async function lageVoorraad(container: MedusaContainer) {
  const cfg = readLowStockConfig()
  if (!cfg.enabled) return
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: locations } = await query.graph({ entity: "stock_location", fields: ["id"], filters: { name: cfg.location } })
  if (!locations[0]) {
    logger.warn(`[lage-voorraad] locatie "${cfg.location}" bestaat niet`)
    return
  }
  const { data: levels } = await query.graph({
    entity: "inventory_level",
    fields: ["stocked_quantity", "reserved_quantity", "updated_at", "inventory_item.sku", "inventory_item.title"],
    filters: { location_id: locations[0].id },
  })
  const rows = selectLowStock(
    (levels as any[])
      .filter((l) => l.inventory_item?.sku)
      .map((l) => ({ sku: l.inventory_item.sku, title: l.inventory_item.title, stocked_quantity: Number(l.stocked_quantity), reserved_quantity: Number(l.reserved_quantity ?? 0), updated_at: l.updated_at })),
    cfg.threshold
  )
  if (!rows.length) return
  logger.info(`[lage-voorraad] ${rows.length} artikel(en) onder ${cfg.threshold}: ${rows.map((r) => `${r.sku}=${r.available}`).join(", ")}`)
  if (!MAILS_ENABLED) return
  const day = new Date().toISOString().slice(0, 10)
  await container.resolve(Modules.NOTIFICATION).createNotifications({
    to: cfg.to,
    channel: "email",
    template: "low-stock",
    trigger_type: "low-stock",
    resource_id: day,
    resource_type: "inventory",
    idempotency_key: `low-stock-${day}`,
    data: { threshold: cfg.threshold, rows },
  })
}

export const config = { name: "lage-voorraad", schedule: "0 7 * * *" }
