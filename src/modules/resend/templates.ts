// NL-mailtemplates voor RC CHOICE. Pure functies: data in, { subject, html, text } uit.
// Geen beloftes die we niet waar kunnen maken; levertijd komt uit de data.

export type MailContent = { subject: string; html: string; text: string }

export type OrderMailData = {
  display_id?: number | string | null
  first_name?: string | null
  items?: { title?: string | null; quantity?: number | null; total?: number | null }[]
  item_total?: number | null
  shipping_total?: number | null
  discount_total?: number | null
  tax_total?: number | null
  total?: number | null
  currency_code?: string | null
  shipping_address?: {
    first_name?: string | null
    last_name?: string | null
    address_1?: string | null
    postal_code?: string | null
    city?: string | null
    country_code?: string | null
  } | null
  order_url?: string | null
  delivery_time?: string | null
  returns_url?: string | null
  shop_url?: string | null
}

export type ShipmentMailData = {
  display_id?: number | string | null
  first_name?: string | null
  tracking_numbers?: string[]
  tracking_urls?: string[]
  order_url?: string | null
  shop_url?: string | null
}

export type PasswordResetMailData = { reset_url: string; shop_url?: string | null }

export const BRAND = "RC CHOICE"
export const SUPPORT_EMAIL = "service@renardcommerce.com"
// Zelfde gegevens als de website (rc-storefront src/lib/content/pages.ts → COMPANY).
export const LEGAL_NAME = "Renard Commerce"
export const KVK = "80198961"

// Huisstijl = storefront (tailwind.config.js): paper, bone, ink, gold, grey-50.
export const COLORS = { paper: "#FAF8F3", bone: "#EDE8DC", ink: "#111317", gold: "#C9A24B", muted: "#4B5563", white: "#FFFFFF" }
const C = COLORS

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** € 21,95 (Medusa v2 rekent in hoofdeenheden). */
export function formatMoney(amount: unknown, currency = "eur"): string {
  const n = Number(amount ?? 0)
  return new Intl.NumberFormat("nl-NL", {
    style: "currency",
    currency: (currency || "eur").toUpperCase(),
  })
    .format(Number.isFinite(n) ? n : 0)
    .replace(/ /g, " ")
}

function safeUrl(url: unknown): string | null {
  if (typeof url !== "string") return null
  try {
    const u = new URL(url)
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null
  } catch {
    return null
  }
}

function layout(title: string, body: string, opts: { preheader?: string; shopUrl?: string | null } = {}): string {
  const shop = safeUrl(opts.shopUrl)
  const logo = `<span style="font-size:20px;letter-spacing:3px;font-weight:bold;color:${C.ink}">RC <span style="color:${C.gold}">CHOICE</span></span>`
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:${C.paper};font-family:Arial,Helvetica,sans-serif;color:${C.ink}">
${opts.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(opts.preheader)}</div>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 16px">${shop ? `<a href="${escapeHtml(shop)}" style="text-decoration:none">${logo}</a>` : logo}</td></tr>
<tr><td style="background:${C.white};border:1px solid ${C.bone};border-radius:12px;padding:28px;font-size:15px;line-height:1.6">${body}</td></tr>
<tr><td style="padding:20px 4px 0;font-size:12px;color:${C.muted};line-height:1.6">Vragen? Beantwoord deze e-mail of mail naar <a href="mailto:${SUPPORT_EMAIL}" style="color:${C.ink}">${SUPPORT_EMAIL}</a>.<br>${BRAND} is de handelsnaam van ${LEGAL_NAME} · KvK ${KVK}</td></tr>
</table></td></tr></table></body></html>`
}

function button(url: string, label: string) {
  return `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:${C.ink};color:${C.white};text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:bold">${escapeHtml(label)}</a></p>`
}

const COUNTRY_NAMES: Record<string, string> = { nl: "Nederland", be: "België" }
export const countryName = (cc?: string | null) => COUNTRY_NAMES[(cc ?? "").toLowerCase()] ?? (cc ?? "").toUpperCase()

const greet = (name?: string | null) => (name ? `Hoi ${escapeHtml(name)},` : "Hoi,")

export function orderPlacedMail(d: OrderMailData): MailContent {
  const cur = d.currency_code ?? "eur"
  const nr = d.display_id != null ? `#${d.display_id}` : ""
  const subject = `Bedankt voor je bestelling ${nr}`.trim()
  const items = d.items ?? []
  const rows = items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0">${escapeHtml(i.quantity ?? 1)}× ${escapeHtml(i.title)}</td><td align="right" style="padding:6px 0;white-space:nowrap">${formatMoney(i.total, cur)}</td></tr>`
    )
    .join("")
  const a = d.shipping_address
  const address = a
    ? [
        [a.first_name, a.last_name].filter(Boolean).join(" "),
        a.address_1,
        [a.postal_code, a.city].filter(Boolean).join(" "),
        countryName(a.country_code),
      ]
        .filter(Boolean)
        .map(escapeHtml)
        .join("<br>")
    : ""
  const orderUrl = safeUrl(d.order_url)
  const returnsUrl = safeUrl(d.returns_url)
  const discount = Number(d.discount_total ?? 0)

  const html = layout(
    subject,
    `<p>${greet(d.first_name)}</p>
<p>Bedankt voor je bestelling bij ${BRAND}. We hebben je bestelling ${escapeHtml(nr)} en je betaling ontvangen.${
      d.delivery_time ? ` De levertijd is ${escapeHtml(d.delivery_time)}.` : ""
    } Je krijgt een e-mail zodra je pakket onderweg is.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${C.bone};border-bottom:1px solid ${C.bone};margin:16px 0">${rows}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td>Subtotaal</td><td align="right">${formatMoney(d.item_total, cur)}</td></tr>
${discount > 0 ? `<tr><td>Korting</td><td align="right">−${formatMoney(discount, cur)}</td></tr>` : ""}
<tr><td>Verzending</td><td align="right">${formatMoney(d.shipping_total, cur)}</td></tr>
<tr><td style="font-weight:bold;padding-top:6px">Totaal (incl. btw)</td><td align="right" style="font-weight:bold;padding-top:6px">${formatMoney(d.total, cur)}</td></tr>
<tr><td style="color:${C.muted};font-size:13px">Waarvan btw</td><td align="right" style="color:${C.muted};font-size:13px">${formatMoney(d.tax_total, cur)}</td></tr>
</table>
${address ? `<p style="margin-top:20px"><strong>Verzendadres</strong><br>${address}</p>` : ""}
${orderUrl ? button(orderUrl, "Bekijk je bestelling") : ""}
<p style="font-size:13px;color:${C.muted}">Je hebt 14 dagen bedenktijd na ontvangst. ${
      returnsUrl
        ? `Hoe retourneren werkt, lees je op <a href="${escapeHtml(returnsUrl)}" style="color:${C.ink}">onze retourpagina</a>.`
        : "Kijk voor retourneren op onze website."
    }</p>`,
    { preheader: `We hebben je bestelling ${nr} ontvangen.`.replace("  ", " "), shopUrl: d.shop_url }
  )

  const text = [
    greet(d.first_name).replace(/&#39;/g, "'"),
    "",
    `Bedankt voor je bestelling bij ${BRAND}. We hebben je bestelling ${nr} en je betaling ontvangen.`,
    "",
    ...items.map((i) => `${i.quantity ?? 1}x ${i.title ?? ""} - ${formatMoney(i.total, cur)}`),
    "",
    `Subtotaal: ${formatMoney(d.item_total, cur)}`,
    ...(discount > 0 ? [`Korting: -${formatMoney(discount, cur)}`] : []),
    `Verzending: ${formatMoney(d.shipping_total, cur)}`,
    `Totaal (incl. btw): ${formatMoney(d.total, cur)}`,
    ...(orderUrl ? ["", `Bekijk je bestelling: ${orderUrl}`] : []),
    "",
    `Je hebt 14 dagen bedenktijd na ontvangst.${returnsUrl ? ` Retourneren: ${returnsUrl}` : ""}`,
    "",
    `Vragen? Beantwoord deze e-mail of mail naar ${SUPPORT_EMAIL}.`,
  ].join("\n")

  return { subject, html, text }
}

export function shipmentCreatedMail(d: ShipmentMailData): MailContent {
  const nr = d.display_id != null ? `#${d.display_id}` : ""
  const subject = `Je bestelling ${nr} is onderweg`.replace("  ", " ").trim()
  const urls = (d.tracking_urls ?? []).map(safeUrl).filter((u): u is string => !!u)
  const codes = (d.tracking_numbers ?? []).filter(Boolean)
  const orderUrl = safeUrl(d.order_url)
  const html = layout(
    subject,
    `<p>${greet(d.first_name)}</p>
<p>Goed nieuws: je bestelling ${escapeHtml(nr)} is verzonden.</p>
${codes.length ? `<p>Track &amp; trace: <strong>${codes.map(escapeHtml).join(", ")}</strong></p>` : ""}
${urls[0] ? button(urls[0], "Volg je pakket") : ""}
${orderUrl ? `<p><a href="${escapeHtml(orderUrl)}" style="color:${C.ink}">Bekijk je bestelling</a></p>` : ""}`,
    { preheader: `Je bestelling ${nr} is verzonden.`.replace("  ", " "), shopUrl: d.shop_url }
  )
  const text = [
    greet(d.first_name).replace(/&#39;/g, "'"),
    "",
    `Goed nieuws: je bestelling ${nr} is verzonden.`,
    ...(codes.length ? [`Track & trace: ${codes.join(", ")}`] : []),
    ...(urls[0] ? [`Volg je pakket: ${urls[0]}`] : []),
    "",
    `Vragen? Beantwoord deze e-mail of mail naar ${SUPPORT_EMAIL}.`,
  ].join("\n")
  return { subject, html, text }
}

export function passwordResetMail(d: PasswordResetMailData): MailContent {
  const url = safeUrl(d.reset_url)
  if (!url) throw new Error("passwordResetMail: ongeldige reset_url")
  const subject = `Nieuw wachtwoord instellen voor ${BRAND}`
  const html = layout(
    subject,
    `<p>Hoi,</p>
<p>Je hebt gevraagd om een nieuw wachtwoord voor je account bij ${BRAND}. Klik op de knop om een nieuw wachtwoord in te stellen. De link is beperkt geldig.</p>
${button(url, "Nieuw wachtwoord instellen")}
<p style="font-size:13px;color:${C.muted}">Heb je dit niet aangevraagd? Dan kun je deze e-mail negeren; je wachtwoord blijft hetzelfde.</p>`,
    { preheader: "Stel een nieuw wachtwoord in voor je account.", shopUrl: d.shop_url }
  )
  const text = [
    "Hoi,",
    "",
    `Je hebt gevraagd om een nieuw wachtwoord voor je account bij ${BRAND}.`,
    `Stel een nieuw wachtwoord in via: ${url}`,
    "",
    "Heb je dit niet aangevraagd? Dan kun je deze e-mail negeren.",
  ].join("\n")
  return { subject, html, text }
}

export type LowStockMailData = { threshold: number; rows: { sku: string; title: string; available: number; soldOut: boolean }[] }

/** Interne melding (niet voor klanten): artikelen met lage webshopvoorraad. */
export function lowStockMail(d: LowStockMailData): MailContent {
  const rows = Array.isArray(d.rows) ? d.rows : []
  const subject = `Lage webshopvoorraad: ${rows.length} artikel${rows.length === 1 ? "" : "en"} onder ${d.threshold}`
  const line = (r: LowStockMailData["rows"][number]) => `${r.soldOut ? "UITVERKOCHT" : `${r.available} st`} · ${r.title} (${r.sku})`
  const html = layout(
    subject,
    `<p>Deze artikelen staan in de webshop onder de ${escapeHtml(d.threshold)} stuks (beschikbaar = voorraad min open orders):</p>
<ul style="padding-left:18px">${rows.map((r) => `<li>${escapeHtml(line(r))}</li>`).join("")}</ul>
<p style="font-size:13px;color:${C.muted}">Een nieuwe doos toewijzen is een handmatig besluit (voorraadscript). Deze melding stuurt de webshop elke ochtend zolang er iets te melden is.</p>`,
    { preheader: subject }
  )
  const text = [subject, "", ...rows.map(line), "", "Een nieuwe doos toewijzen is een handmatig besluit (voorraadscript)."].join("\n")
  return { subject, html, text }
}

export type ChannelDockAssignMailData = {
  display_id: number | string | null
  seq_order_id: string | null
  cd_order_id: string
  center_name: string
  country: string
  lines: { ean: string; title: string; quantity: number }[]
  failed_eans: string[]
  admin_url: string
}

/** Interne mail (fase 1): nieuwe webshoporder met de hand toewijzen aan E-Freight in ChannelDock. */
export function channelDockAssignMail(d: ChannelDockAssignMailData): MailContent {
  const nr = d.display_id != null ? `#${d.display_id}` : d.cd_order_id
  const hold = Array.isArray(d.failed_eans) && d.failed_eans.length > 0
  const subject = `${hold ? "ON HOLD – " : ""}Toewijzen aan ${d.center_name}: webshoporder ${nr}`
  const lines = (Array.isArray(d.lines) ? d.lines : []).map((l) => `${l.quantity} × ${l.title} (EAN ${l.ean})`)
  const zoek = d.seq_order_id ?? d.cd_order_id
  const admin = safeUrl(d.admin_url)
  const html = layout(
    subject,
    `<p>Nieuwe webshoporder <strong>${escapeHtml(nr)}</strong> staat in ChannelDock (order-id ${escapeHtml(d.cd_order_id)}, land ${escapeHtml(d.country)}).</p>
${hold ? `<p style="color:#B42318"><strong>Let op:</strong> ChannelDock herkent deze EAN's niet; de order staat on-hold: ${escapeHtml(d.failed_eans.join(", "))}</p>` : ""}
<ul style="padding-left:18px">${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>
<p><strong>Toewijzen:</strong> ChannelDock → Orders → zoek <strong>${escapeHtml(zoek)}</strong> → "Assign to fulfillment center" → ${escapeHtml(d.center_name)}.</p>
${admin ? button(admin, "Order in de webshop-admin") : ""}
<p style="font-size:13px;color:${C.muted}">Interne melding (fase 1: auto-assign staat uit). Uitzetten: CHANNELDOCK_ASSIGN_ALERT=false.</p>`,
    { preheader: subject }
  )
  const text = [
    subject,
    "",
    `ChannelDock-order-id: ${d.cd_order_id} · land ${d.country}`,
    ...(hold ? [`LET OP: on-hold, onbekende EAN's: ${d.failed_eans.join(", ")}`] : []),
    ...lines,
    "",
    `Toewijzen: ChannelDock → Orders → zoek ${zoek} → "Assign to fulfillment center" → ${d.center_name}.`,
    ...(admin ? [`Admin: ${admin}`] : []),
  ].join("\n")
  return { subject, html, text }
}

export const TEMPLATES = {
  "order-placed": (d: Record<string, unknown>) => orderPlacedMail(d as OrderMailData),
  "shipment-created": (d: Record<string, unknown>) => shipmentCreatedMail(d as ShipmentMailData),
  "password-reset": (d: Record<string, unknown>) => passwordResetMail(d as PasswordResetMailData),
  "low-stock": (d: Record<string, unknown>) => lowStockMail(d as LowStockMailData),
  "channeldock-assign": (d: Record<string, unknown>) => channelDockAssignMail(d as ChannelDockAssignMailData),
} as const

export type TemplateName = keyof typeof TEMPLATES

export function renderTemplate(name: string, data: Record<string, unknown>): MailContent {
  const fn = (TEMPLATES as Record<string, (d: Record<string, unknown>) => MailContent>)[name]
  if (!fn) throw new Error(`Onbekende mailtemplate: ${name}`)
  return fn(data)
}
