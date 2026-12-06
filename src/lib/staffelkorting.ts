// Staffelkorting zoals op bol: per product (winkelwagenregel)
//   2–3 stuks −4 %, 4–7 stuks −8 %, 8+ stuks −12 %.
// Puur (geen Medusa-imports), zodat het los te testen is.
// Moet gelijk blijven aan TIER_DISCOUNTS in rc-storefront
// (src/lib/util/tier-discount.ts).

export type Staffel = {
  code: string
  min: number
  maxExclusive: number | null
  percentage: number
}

export const STAFFELS: Staffel[] = [
  { code: "STAFFEL-2", min: 2, maxExclusive: 4, percentage: 4 },
  { code: "STAFFEL-4", min: 4, maxExclusive: 8, percentage: 8 },
  { code: "STAFFEL-8", min: 8, maxExclusive: null, percentage: 12 },
]

/** De staffel die bij een aantal hoort (of null onder de 2 stuks). */
export function staffelVoorAantal(quantity: number, staffels = STAFFELS) {
  return (
    staffels.find(
      (s) =>
        quantity >= s.min && (s.maxExclusive === null || quantity < s.maxExclusive)
    ) ?? null
  )
}

/** "2–3 stuks" / "8+ stuks" voor de log. */
export function staffelLabel(s: Staffel) {
  return `${s.min}${s.maxExclusive ? `–${s.maxExclusive - 1}` : "+"} stuks`
}

/** Invoer voor createPromotionsWorkflow: automatische %-korting per regel. */
export function staffelPromotionInput(s: Staffel, currency = "eur") {
  const targetRules: {
    attribute: string
    operator: "gte" | "lt"
    values: string[]
  }[] = [{ attribute: "items.quantity", operator: "gte", values: [String(s.min)] }]
  if (s.maxExclusive) {
    targetRules.push({
      attribute: "items.quantity",
      operator: "lt",
      values: [String(s.maxExclusive)],
    })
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
