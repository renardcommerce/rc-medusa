import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateProductVariantsWorkflow } from "@medusajs/medusa/core-flows"
import { readFileSync } from "fs"

/**
 * Afmetingen/gewicht importeren per variant (WP8). Standaard DRY-RUN: schrijft niets.
 *
 *   npx medusa exec ./src/scripts/afmetingen-import.ts csv=/pad/afmetingen.csv
 *   npx medusa exec ./src/scripts/afmetingen-import.ts csv=/pad/afmetingen.csv apply
 *
 * CSV met kopregel (scheiding ; , of tab), kolommen in willekeurige volgorde:
 *   sku | lengte_cm | breedte_cm | hoogte_cm | gewicht_g
 * Decimaal mag met komma of punt. Lege cel = veld niet wijzigen.
 * Opslag in Medusa: length/width/height in cm, weight in gram (zoals in de CSV).
 * Het gewicht gaat per orderregel mee naar ChannelDock (PR #14, veld weight_g) → gebruik
 * het verzendgewicht incl. verpakking.
 */

export type DimRow = { sku: string; length?: number; width?: number; height?: number; weight?: number }

const COLS: Record<string, keyof Omit<DimRow, "sku">> = {
  lengte_cm: "length",
  breedte_cm: "width",
  hoogte_cm: "height",
  gewicht_g: "weight",
}

export function parseDimensionsCsv(text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  const errors: string[] = []
  const rows: DimRow[] = []
  if (!lines.length) return { rows, errors: ["leeg bestand"] }
  const sep = lines[0].includes(";") ? ";" : lines[0].includes("\t") ? "\t" : ","
  const header = lines[0].split(sep).map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""))
  const skuIdx = header.indexOf("sku")
  if (skuIdx < 0) return { rows, errors: ["kolom 'sku' ontbreekt"] }
  const unknown = header.filter((h) => h !== "sku" && !COLS[h])
  if (unknown.length) errors.push(`onbekende kolommen genegeerd: ${unknown.join(", ")}`)
  const seen = new Set<string>()
  lines.slice(1).forEach((line, i) => {
    const cells = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""))
    const sku = cells[skuIdx]
    if (!sku) return errors.push(`regel ${i + 2}: geen sku`)
    if (seen.has(sku)) return errors.push(`regel ${i + 2}: dubbele sku ${sku}`)
    seen.add(sku)
    const row: DimRow = { sku }
    let bad = false
    header.forEach((h, idx) => {
      const field = COLS[h]
      const raw = cells[idx]
      if (!field || raw === undefined || raw === "") return
      const n = Number(raw.replace(",", "."))
      if (!Number.isFinite(n) || n <= 0 || n > 100000) {
        errors.push(`regel ${i + 2}: ${h}="${raw}" ongeldig`)
        bad = true
        return
      }
      row[field] = field === "weight" ? Math.round(n) : Math.round(n * 10) / 10
    })
    if (!bad) rows.push(row)
  })
  return { rows, errors }
}

export default async function afmetingenImport({ container, args }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const opts = new Map((args ?? []).map((a) => (a.includes("=") ? (a.split(/=(.*)/s).slice(0, 2) as [string, string]) : [a, "1"])))
  const apply = opts.has("apply")
  const log = (m: string) => logger.info(`[afmetingen] ${m}`)
  const csvPath = opts.get("csv")
  if (!csvPath) throw new Error("Geef csv=/pad/afmetingen.csv op.")

  const { rows, errors } = parseDimensionsCsv(readFileSync(csvPath, "utf8"))
  errors.forEach((e) => logger.warn(`[afmetingen] CSV: ${e}`))
  const { data: variants } = await query.graph({
    entity: "product_variant",
    fields: ["id", "sku", "length", "width", "height", "weight"],
    filters: { sku: rows.map((r) => r.sku) },
  })
  const bySku = new Map((variants as any[]).map((v) => [v.sku, v]))
  const missing = rows.filter((r) => !bySku.has(r.sku)).map((r) => r.sku)
  if (missing.length) logger.warn(`[afmetingen] SKU niet in Medusa: ${missing.join(", ")}`)

  const changes = rows
    .filter((r) => bySku.has(r.sku))
    .map((r) => {
      const v = bySku.get(r.sku)
      const update: Record<string, number> = {}
      for (const f of ["length", "width", "height", "weight"] as const) {
        if (r[f] !== undefined && Number(v[f]) !== r[f]) update[f] = r[f]!
      }
      return { v, update }
    })
    .filter((c) => Object.keys(c.update).length)

  for (const { v, update } of changes) {
    const diff = Object.entries(update).map(([k, n]) => `${k} ${v[k] ?? "–"}→${n}`).join(", ")
    log(`${apply ? "ZET" : "ZOU ZETTEN"} ${v.sku}: ${diff}`)
  }
  log(`CSV-regels: ${rows.length}, gevonden: ${rows.length - missing.length}, te wijzigen: ${changes.length}, fouten: ${errors.length}`)

  if (!apply) return log('Dry-run: niets geschreven. Voeg "apply" toe om te schrijven.')
  if (errors.some((e) => !e.startsWith("onbekende kolommen"))) throw new Error("CSV bevat fouten; eerst corrigeren.")
  for (const { v, update } of changes) {
    await updateProductVariantsWorkflow(container).run({ input: { selector: { id: v.id }, update } })
  }
  log(`Geschreven: ${changes.length} varianten.`)
}
