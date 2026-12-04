import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  batchInventoryItemLevelsWorkflow,
  createInventoryItemsWorkflow,
  updateProductVariantsWorkflow,
  updateStockLocationsWorkflow,
} from "@medusajs/medusa/core-flows"
import { readFileSync } from "fs"

/**
 * Voorraad via E-Freight + oververkoop-guard (WP7). NOG NIET UITVOEREN op
 * productie zonder akkoord van Renard.
 *
 * Standaard DRY-RUN: toont alleen de huidige stand en wat er zou gebeuren.
 *
 *   npx medusa exec ./src/scripts/voorraad-efreight.ts csv=/pad/voorraad.csv
 *   npx medusa exec ./src/scripts/voorraad-efreight.ts csv=/pad/voorraad.csv apply
 *   ... + rest-op-nul   (alle overige varianten ook beheerd, voorraad 0 = niet bestelbaar)
 *
 * CSV: kolommen sku;aantal (of sku,aantal), sku = EAN. Aantal = VRIJE
 * E-Freight-voorraad (reserveringen voor bol al afgetrokken). Absolute stand:
 * nogmaals draaien zet dezelfde stand, telt niet op.
 *
 * Wat "apply" doet:
 *  1. Voorraadlocatie "E-Freight" (Vanadiumweg 13, 3812 PX Amersfoort).
 *     Bestaat die niet en is er precies één locatie, dan wordt die hernoemd
 *     (verzendopties/koppelingen blijven intact). Meer locaties → stopt.
 *  2. Per SKU uit de CSV: inventory item (zo nodig aanmaken + koppelen),
 *     manage_inventory=true, allow_backorder=false, voorraad op E-Freight.
 *  3. Met rest-op-nul: alle overige varianten idem met voorraad 0.
 * Medusa blokkeert daarna zelf "in winkelwagen" en afrekenen boven de voorraad
 * (oververkoop-guard) en reserveert voorraad bij een order.
 */

export const EFREIGHT = {
  name: "E-Freight",
  address: { address_1: "Vanadiumweg 13", postal_code: "3812 PX", city: "Amersfoort", country_code: "NL" },
}

export function parseStockCsv(text: string) {
  const rows: { sku: string; quantity: number }[] = []
  const errors: string[] = []
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((line, i) => {
      const [skuRaw, qtyRaw] = line.split(/[;,\t]/).map((c) => (c ?? "").trim().replace(/^"|"$/g, ""))
      if (i === 0 && !/^\d+$/.test(qtyRaw ?? "")) return // kopregel
      const qty = Number(qtyRaw)
      if (!skuRaw || !Number.isInteger(qty) || qty < 0) {
        errors.push(`regel ${i + 1}: ongeldig "${line}"`)
        return
      }
      rows.push({ sku: skuRaw, quantity: qty })
    })
  const seen = new Set<string>()
  for (const r of rows) {
    if (seen.has(r.sku)) errors.push(`dubbele sku ${r.sku}`)
    seen.add(r.sku)
  }
  return { rows, errors }
}

export default async function voorraadEfreight({ container, args }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const opts = new Map((args ?? []).map((a) => (a.includes("=") ? (a.split(/=(.*)/s).slice(0, 2) as [string, string]) : [a, "1"])))
  const apply = opts.has("apply")
  const restOpNul = opts.has("rest-op-nul")
  const log = (m: string) => logger.info(`[voorraad] ${m}`)

  // --- 1. Huidige stand -----------------------------------------------------
  const { data: locations } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "address.city", "sales_channels.name", "fulfillment_sets.name", "fulfillment_sets.service_zones.shipping_options.name"],
  })
  log(`Voorraadlocaties: ${locations.length}`)
  for (const l of locations as any[]) {
    const opts = (l.fulfillment_sets ?? []).flatMap((f: any) => (f.service_zones ?? []).flatMap((z: any) => (z.shipping_options ?? []).map((o: any) => o.name)))
    log(`  - ${l.name} (${l.address?.city ?? "?"}) kanalen=[${(l.sales_channels ?? []).map((s: any) => s.name).join(", ")}] verzendopties=[${opts.join(", ")}]`)
  }
  const { data: variants } = await query.graph({
    entity: "product_variant",
    fields: ["id", "sku", "title", "manage_inventory", "allow_backorder", "product.title", "inventory_items.inventory_item_id"],
  })
  const managed = (variants as any[]).filter((v) => v.manage_inventory).length
  const withItem = (variants as any[]).filter((v) => (v.inventory_items ?? []).length).length
  log(`Varianten: ${variants.length}, manage_inventory=true: ${managed}, met inventory item: ${withItem}`)

  // --- 2. CSV ---------------------------------------------------------------
  const csvPath = opts.get("csv")
  if (!csvPath) {
    log("Geen csv=… opgegeven: alleen inventarisatie. Klaar.")
    return
  }
  const { rows, errors } = parseStockCsv(readFileSync(csvPath, "utf8"))
  const bySku = new Map((variants as any[]).filter((v) => v.sku).map((v) => [v.sku, v]))
  const missing = rows.filter((r) => !bySku.has(r.sku)).map((r) => r.sku)
  errors.forEach((e) => logger.warn(`[voorraad] CSV: ${e}`))
  if (missing.length) logger.warn(`[voorraad] SKU niet in Medusa: ${missing.join(", ")}`)
  const plan = rows.filter((r) => bySku.has(r.sku))
  if (restOpNul) {
    const inCsv = new Set(rows.map((r) => r.sku))
    for (const v of variants as any[]) if (v.sku && !inCsv.has(v.sku)) plan.push({ sku: v.sku, quantity: 0 })
  }
  for (const r of plan.slice(0, 50)) {
    const v = bySku.get(r.sku)
    log(`  ${apply ? "ZET" : "ZOU ZETTEN"} ${r.sku} → ${r.quantity} st (nu manage_inventory=${v.manage_inventory}, item=${(v.inventory_items ?? []).length ? "ja" : "nee"})`)
  }
  if (plan.length > 50) log(`  … en nog ${plan.length - 50} varianten`)

  if (!apply) {
    log('Dry-run: niets gewijzigd. Voeg het argument "apply" toe om uit te voeren.')
    return
  }
  if (errors.length) {
    throw new Error("CSV bevat fouten; eerst corrigeren.")
  }

  // --- 3. Locatie E-Freight -------------------------------------------------
  let location = (locations as any[]).find((l) => l.name === EFREIGHT.name)
  if (!location) {
    if (locations.length !== 1) {
      throw new Error(`Geen locatie "${EFREIGHT.name}" en ${locations.length} locaties: kies handmatig welke het wordt.`)
    }
    await updateStockLocationsWorkflow(container).run({
      input: { selector: { id: locations[0].id }, update: { name: EFREIGHT.name, address: EFREIGHT.address } },
    })
    location = { ...locations[0], name: EFREIGHT.name }
    log(`Locatie "${locations[0].name}" hernoemd naar "${EFREIGHT.name}" (koppelingen blijven).`)
  }

  // --- 4. Inventory items, manage_inventory, niveaus ------------------------
  const toCreate: any[] = []
  const levelCreates: any[] = []
  const levelUpdates: any[] = []
  const { data: levels } = await query.graph({
    entity: "inventory_level",
    fields: ["inventory_item_id", "location_id"],
    filters: { location_id: location.id },
  })
  const hasLevel = new Set((levels as any[]).map((l) => l.inventory_item_id))

  for (const r of plan) {
    const v = bySku.get(r.sku)
    const itemId = v.inventory_items?.[0]?.inventory_item_id
    if (!itemId) {
      toCreate.push({ v, r })
    } else if (hasLevel.has(itemId)) {
      levelUpdates.push({ inventory_item_id: itemId, location_id: location.id, stocked_quantity: r.quantity })
    } else {
      levelCreates.push({ inventory_item_id: itemId, location_id: location.id, stocked_quantity: r.quantity })
    }
  }

  // Bestaand (ongekoppeld) inventory item met dezelfde SKU hergebruiken.
  if (toCreate.length) {
    const { data: existing } = await query.graph({
      entity: "inventory_item",
      fields: ["id", "sku", "location_levels.location_id"],
      filters: { sku: toCreate.map(({ v }) => v.sku) },
    })
    const bySkuItem = new Map((existing as any[]).map((i) => [i.sku, i]))
    for (const { v, r } of [...toCreate]) {
      const item = bySkuItem.get(v.sku)
      if (!item) continue
      await link.create({
        [Modules.PRODUCT]: { variant_id: v.id },
        [Modules.INVENTORY]: { inventory_item_id: item.id },
        data: { required_quantity: 1 },
      })
      const lvl = { inventory_item_id: item.id, location_id: location.id, stocked_quantity: r.quantity }
      ;(item.location_levels ?? []).some((l: any) => l.location_id === location.id) ? levelUpdates.push(lvl) : levelCreates.push(lvl)
      toCreate.splice(toCreate.findIndex((t) => t.v.id === v.id), 1)
      log(`Bestaand inventory item ${v.sku} gekoppeld`)
    }
  }
  if (toCreate.length) {
    const { result } = await createInventoryItemsWorkflow(container).run({
      input: {
        items: toCreate.map(({ v, r }) => ({
          sku: v.sku,
          title: v.product?.title ?? v.title,
          location_levels: [{ location_id: location.id, stocked_quantity: r.quantity }],
        })),
      },
    })
    for (let i = 0; i < toCreate.length; i++) {
      await link.create({
        [Modules.PRODUCT]: { variant_id: toCreate[i].v.id },
        [Modules.INVENTORY]: { inventory_item_id: (result as any[])[i].id },
        data: { required_quantity: 1 },
      })
    }
    log(`Inventory items aangemaakt en gekoppeld: ${toCreate.length}`)
  }
  if (levelCreates.length || levelUpdates.length) {
    await batchInventoryItemLevelsWorkflow(container).run({
      input: { create: levelCreates, update: levelUpdates, delete: [] },
    })
    log(`Voorraadniveaus: ${levelCreates.length} nieuw, ${levelUpdates.length} bijgewerkt`)
  }
  const ids = plan.map((r) => bySku.get(r.sku).id)
  await updateProductVariantsWorkflow(container).run({
    input: { selector: { id: ids }, update: { manage_inventory: true, allow_backorder: false } },
  })
  log(`manage_inventory=true, allow_backorder=false voor ${ids.length} varianten. Klaar.`)
}
