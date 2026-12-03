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
}

export type ShipmentMailData = {
  display_id?: number | string | null
  first_name?: string | null
  tracking_numbers?: string[]
  tracking_urls?: string[]
  order_url?: string | null
}

export type PasswordResetMailData = { reset_url: string }

export const BRAND = "RC CHOICE"
export const SUPPORT_EMAIL = "service@renardcommerce.com"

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

function layout(title: string, body: string): string {
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#f7f5f0;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f5f0;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:28px">
<tr><td style="font-size:18px;letter-spacing:4px;font-weight:bold;padding-bottom:20px">RC <span style="color:#c9a24a">CHOICE</span></td></tr>
<tr><td style="font-size:15px;line-height:1.6">${body}</td></tr>
<tr><td style="padding-top:28px;font-size:12px;color:#6b6b6b;line-height:1.5">Vragen? Mail naar <a href="mailto:${SUPPORT_EMAIL}" style="color:#1a1a1a">${SUPPORT_EMAIL}</a>.<br>${BRAND} is een handelsnaam van Renard Commerce.</td></tr>
</table></td></tr></table></body></html>`
}

function button(url: string, label: string) {
  return `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#1a1a1a;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:bold">${escapeHtml(label)}</a></p>`
}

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
        (a.country_code ?? "").toUpperCase(),
      ]
        .filter(Boolean)
        .map(escapeHtml)
        .join("<br>")
    : ""
  const orderUrl = safeUrl(d.order_url)
  const discount = Number(d.discount_total ?? 0)

  const html = layout(
    subject,
    `<p>${greet(d.first_name)}</p>
<p>Bedankt voor je bestelling bij ${BRAND}. We hebben je bestelling ${escapeHtml(nr)} en je betaling ontvangen.${
      d.delivery_time ? ` De levertijd is ${escapeHtml(d.delivery_time)}.` : ""
    } Je krijgt een e-mail zodra je pakket onderweg is.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #eee;border-bottom:1px solid #eee;margin:16px 0">${rows}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td>Subtotaal</td><td align="right">${formatMoney(d.item_total, cur)}</td></tr>
${discount > 0 ? `<tr><td>Korting</td><td align="right">−${formatMoney(discount, cur)}</td></tr>` : ""}
<tr><td>Verzending</td><td align="right">${formatMoney(d.shipping_total, cur)}</td></tr>
<tr><td style="font-weight:bold;padding-top:6px">Totaal (incl. btw)</td><td align="right" style="font-weight:bold;padding-top:6px">${formatMoney(d.total, cur)}</td></tr>
<tr><td style="color:#6b6b6b;font-size:13px">Waarvan btw</td><td align="right" style="color:#6b6b6b;font-size:13px">${formatMoney(d.tax_total, cur)}</td></tr>
</table>
${address ? `<p style="margin-top:20px"><strong>Verzendadres</strong><br>${address}</p>` : ""}
${orderUrl ? button(orderUrl, "Bekijk je bestelling") : ""}
<p style="font-size:13px;color:#6b6b6b">Je hebt 14 dagen bedenktijd na ontvangst. Kijk voor retourneren op onze website.</p>`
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
    `Vragen? ${SUPPORT_EMAIL}`,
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
${orderUrl ? `<p><a href="${escapeHtml(orderUrl)}" style="color:#1a1a1a">Bekijk je bestelling</a></p>` : ""}`
  )
  const text = [
    greet(d.first_name).replace(/&#39;/g, "'"),
    "",
    `Goed nieuws: je bestelling ${nr} is verzonden.`,
    ...(codes.length ? [`Track & trace: ${codes.join(", ")}`] : []),
    ...(urls[0] ? [`Volg je pakket: ${urls[0]}`] : []),
    "",
    `Vragen? ${SUPPORT_EMAIL}`,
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
<p style="font-size:13px;color:#6b6b6b">Heb je dit niet aangevraagd? Dan kun je deze e-mail negeren; je wachtwoord blijft hetzelfde.</p>`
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

export const TEMPLATES = {
  "order-placed": (d: Record<string, unknown>) => orderPlacedMail(d as OrderMailData),
  "shipment-created": (d: Record<string, unknown>) => shipmentCreatedMail(d as ShipmentMailData),
  "password-reset": (d: Record<string, unknown>) => passwordResetMail(d as PasswordResetMailData),
} as const

export type TemplateName = keyof typeof TEMPLATES

export function renderTemplate(name: string, data: Record<string, unknown>): MailContent {
  const fn = (TEMPLATES as Record<string, (d: Record<string, unknown>) => MailContent>)[name]
  if (!fn) throw new Error(`Onbekende mailtemplate: ${name}`)
  return fn(data)
}
