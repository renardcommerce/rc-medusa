// Gegevens voor de orderbevestiging. Puur (geen Medusa-imports): los testbaar.
//
// Medusa berekent ordertotalen (item_total, items.total, …) alleen als de
// onderdelen mee worden opgehaald: regels met detail (aantal), btw-regels,
// kortingen en verzendmethodes. Zonder die velden gaf query.graph € 0,00 en
// "1×" in de mail (bug 7-12-2026). Daarom dezelfde velden als de store-API
// voor één order (defaultStoreRetrieveOrderFields), maar in query.graph-
// schrijfwijze: "items.*" in plaats van "*items" (dat geeft een ORM-fout).
export const ORDER_MAIL_FIELDS = [
  "id",
  "metadata",
  "display_id",
  "email",
  "currency_code",
  "total",
  "subtotal",
  "tax_total",
  "discount_total",
  "item_total",
  "item_subtotal",
  "item_tax_total",
  "shipping_total",
  "shipping_subtotal",
  "shipping_tax_total",
  "original_total",
  "credit_lines.*",
  "items.*",
  "items.tax_lines.*",
  "items.adjustments.*",
  "items.detail.*",
  "shipping_methods.*",
  "shipping_methods.tax_lines.*",
  "shipping_methods.adjustments.*",
  "shipping_address.*",
  "customer.has_account",
]

type OrderItemLike = {
  title?: string | null
  product_title?: string | null
  variant_title?: string | null
  quantity?: unknown
  detail?: { quantity?: unknown } | null
  total?: unknown
}

function toNumber(v: unknown): number | null {
  if (v === null || v === undefined) return null
  if (typeof v === "number") return v
  if (typeof v === "string") return v.trim() === "" ? null : Number(v)
  if (typeof v === "object") {
    const o = v as { numeric?: unknown; value?: unknown; toJSON?: () => unknown }
    if (o.numeric !== undefined) return toNumber(o.numeric)
    if (o.value !== undefined) return toNumber(o.value)
    if (typeof o.toJSON === "function") return toNumber(o.toJSON())
  }
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * Naam voor de mail: productnaam, met de variant erachter als die iets zegt.
 * Medusa zet in "title" al de productnaam; de variant staat in variant_title.
 * (Voorheen kwam de productnaam dubbel in de mail, order #6.)
 */
export function orderMailItemTitle(i: OrderItemLike | null | undefined): string {
  const name = (i?.product_title || i?.title || "").trim()
  const variant = (i?.variant_title ?? "").trim()
  if (!variant || variant === "Standaard" || variant === "Default variant" || variant === name) {
    return name
  }
  return name ? `${name} (${variant})` : variant
}

/** Regels voor de mail: naam, aantal (ook uit detail) en regeltotaal incl. btw. */
export function orderMailItems(items: OrderItemLike[] | null | undefined) {
  return (items ?? []).map((i) => ({
    title: orderMailItemTitle(i),
    quantity: toNumber(i?.quantity) ?? toNumber(i?.detail?.quantity) ?? 1,
    total: toNumber(i?.total),
  }))
}

/** Totalen voor de mail als gewone getallen (BigNumber -> number). */
export function orderMailTotals(order: Record<string, unknown>) {
  return {
    item_total: toNumber(order.item_total),
    shipping_total: toNumber(order.shipping_total),
    discount_total: toNumber(order.discount_total),
    tax_total: toNumber(order.tax_total),
    total: toNumber(order.total),
  }
}
