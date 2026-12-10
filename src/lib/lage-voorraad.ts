// Melding bij lage webshopvoorraad (wens R 9-12). Standaard UIT.
// Aan: LOW_STOCK_ALERT=true. Drempel: LOW_STOCK_THRESHOLD (standaard 10).
// Ontvanger: LOW_STOCK_ALERT_TO (standaard het service-adres).
// Pure functies, zodat het zonder Medusa te testen is.

export type LowStockConfig = { enabled: boolean; threshold: number; to: string; location: string }

export function readLowStockConfig(env: Record<string, string | undefined> = process.env): LowStockConfig {
  const t = Number(env.LOW_STOCK_THRESHOLD ?? 10)
  return {
    enabled: env.LOW_STOCK_ALERT === "true",
    threshold: Number.isInteger(t) && t > 0 ? t : 10,
    to: (env.LOW_STOCK_ALERT_TO || "service@renardcommerce.com").trim(),
    location: env.MEDUSA_STOCK_LOCATION || "E-Freight",
  }
}

export type StockLevelLike = {
  sku: string
  title?: string | null
  stocked_quantity: number
  reserved_quantity?: number | null
  updated_at?: string | Date | null
}

export type LowStockRow = { sku: string; title: string; available: number; soldOut: boolean }

/**
 * Welke artikelen in de melding horen:
 * - nog voorraad toegewezen (stocked > 0) en beschikbaar (stocked − gereserveerd) onder de drempel;
 * - uitverkocht in het afgelopen etmaal: stocked 0 en het niveau is in de laatste 26 uur gewijzigd.
 * Artikelen die al langer op 0 staan (de 152 zonder webshopvoorraad) niet: die zouden elke dag terugkomen.
 */
export function selectLowStock(levels: StockLevelLike[], threshold: number, now = Date.now()): LowStockRow[] {
  const recent = now - 26 * 3600_000
  const rows: LowStockRow[] = []
  for (const l of levels) {
    const stocked = Math.max(0, Math.floor(Number(l.stocked_quantity) || 0))
    const reserved = Math.max(0, Math.floor(Number(l.reserved_quantity) || 0))
    const available = Math.max(0, stocked - reserved)
    const updated = l.updated_at ? new Date(l.updated_at).getTime() : NaN
    const soldOutRecently = stocked === 0 && Number.isFinite(updated) && updated >= recent
    if ((stocked > 0 && available < threshold) || soldOutRecently) {
      rows.push({ sku: l.sku, title: (l.title ?? "").trim() || l.sku, available, soldOut: available === 0 })
    }
  }
  return rows.sort((a, b) => a.available - b.available || a.sku.localeCompare(b.sku))
}
