// Gedeelde instellingen voor transactionele mails.
export const STOREFRONT_URL = (process.env.STOREFRONT_URL || "https://shop.rcchoice.nl").replace(/\/+$/, "")
export const MAILS_ENABLED = !!process.env.RESEND_API_KEY
// Moet gelijk blijven aan LEVERTIJD in rc-storefront (src/lib/content/pages.ts).
export const DELIVERY_TIME = process.env.MAIL_DELIVERY_TIME || "2 tot 4 werkdagen"

export function countryPath(countryCode?: string | null) {
  const cc = (countryCode || "nl").toLowerCase()
  return /^[a-z]{2}$/.test(cc) ? cc : "nl"
}
