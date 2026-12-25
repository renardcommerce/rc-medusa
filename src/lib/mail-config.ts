import { mailLang } from "../modules/resend/mail-texts"

// Gedeelde instellingen voor transactionele mails.
export const STOREFRONT_URL = (process.env.STOREFRONT_URL || "https://rcchoice.nl").replace(/\/+$/, "")
export const MAILS_ENABLED = !!process.env.RESEND_API_KEY
// Moet gelijk blijven aan LEVERTIJD in rc-storefront (src/lib/content/pages.ts).
export const DELIVERY_TIME = process.env.MAIL_DELIVERY_TIME || "2 tot 4 werkdagen"

export function countryPath(countryCode?: string | null) {
  const cc = (countryCode || "nl").toLowerCase()
  return /^[a-z]{2}$/.test(cc) ? cc : "nl"
}

/**
 * Taal van een klant: de storefront zet het adres waarop de klant bestelde (`/fr`, `/en`, `/de`) in `metadata.market`.
 * Alles wat we niet kennen is Nederlands.
 */
export const mailMarket = (metadata: unknown) => mailLang((metadata as { market?: unknown } | null | undefined)?.market)

/** Eerste deel van het pad voor links: /fr, /en of /de, anders het land (/nl, /be). */
export const marketPath = (metadata: unknown, countryCode?: string | null) => {
  const lang = mailMarket(metadata)
  return lang === "nl" ? countryPath(countryCode) : lang
}

/** Links in mails, per land (nl/be). Retourpagina = /{cc}/content/retourneren in de storefront. */
export const shopUrl = (countryCode?: string | null) => `${STOREFRONT_URL}/${countryPath(countryCode)}`
export const returnsUrl = (countryCode?: string | null) => `${shopUrl(countryCode)}/content/retourneren`
