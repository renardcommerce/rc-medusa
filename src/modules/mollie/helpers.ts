// Pure hulpfuncties voor de Mollie-provider (los testbaar, geen I/O).

export type MedusaSessionStatus =
  | "pending"
  | "authorized"
  | "captured"
  | "canceled"
  | "error"
  | "requires_more"

/** Mollie-betaalstatus -> Medusa payment-session-status. */
export function mapMollieStatus(status?: string | null): MedusaSessionStatus {
  switch (status) {
    case "paid":
      return "captured"
    case "authorized":
      return "authorized"
    case "canceled":
    case "expired":
      return "canceled"
    case "failed":
      return "error"
    case "open":
    case "pending":
    default:
      return "pending"
  }
}

/** Mollie-status -> webhook-actie voor Medusa. */
export function mapMollieWebhookAction(
  status?: string | null
): "captured" | "authorized" | "failed" | "canceled" | "pending" | "not_supported" {
  switch (status) {
    case "paid":
      return "captured"
    case "authorized":
      return "authorized"
    case "failed":
      return "failed"
    case "canceled":
    case "expired":
      return "canceled"
    case "open":
    case "pending":
      return "pending"
    default:
      return "not_supported"
  }
}

/**
 * Medusa v2 rekent in hoofdeenheden (21.95). Mollie wil een string met
 * precies 2 decimalen ("21.95"). Rondt af op centen.
 */
export function toMollieAmount(amount: unknown, currency: string) {
  const n = Number(
    typeof amount === "object" && amount !== null && "toString" in amount
      ? (amount as { toString(): string }).toString()
      : amount
  )
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Ongeldig bedrag voor Mollie: ${String(amount)}`)
  }
  return {
    currency: currency.toUpperCase(),
    value: (Math.round(n * 100) / 100).toFixed(2),
  }
}

const COUNTRY_RE = /^[a-z]{2}$/
const CART_RE = /^cart_[A-Za-z0-9]+$/

/**
 * Bouwt de terugkeer-URL naar de storefront. Alleen de vaste basis-URL uit
 * de config wordt gebruikt; landcode en cart-id worden streng gevalideerd,
 * zodat er geen open redirect ontstaat via door de klant meegestuurde data.
 */
export function buildRedirectUrl(
  storefrontUrl: string,
  countryCode: unknown,
  cartId: unknown
) {
  const base = storefrontUrl.replace(/\/+$/, "")
  const cc =
    typeof countryCode === "string" && COUNTRY_RE.test(countryCode.toLowerCase())
      ? countryCode.toLowerCase()
      : "nl"
  const url = new URL(`${base}/${cc}/checkout/mollie`)
  if (typeof cartId === "string" && CART_RE.test(cartId)) {
    url.searchParams.set("cart_id", cartId)
  }
  return url.toString()
}

/** Mollie-locale op basis van landcode (nl_NL / nl_BE). */
export function mollieLocale(countryCode: unknown) {
  return typeof countryCode === "string" && countryCode.toLowerCase() === "be"
    ? "nl_BE"
    : "nl_NL"
}

/**
 * Mollie stuurt de webhook als form-urlencoded "id=tr_xxx". Haal het id uit
 * de geparste body of uit de ruwe body.
 */
export function extractMolliePaymentId(payload: {
  data?: Record<string, unknown>
  rawData?: string | Buffer
}): string | undefined {
  const fromData = payload?.data?.id
  if (typeof fromData === "string" && fromData.startsWith("tr_")) {
    return fromData
  }
  const raw = payload?.rawData
  if (raw) {
    const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw)
    const id = new URLSearchParams(text).get("id")
    if (id && id.startsWith("tr_")) {
      return id
    }
  }
  return undefined
}
