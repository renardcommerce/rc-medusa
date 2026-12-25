import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MAILS_ENABLED, STOREFRONT_URL, mailMarket, shopUrl } from "../lib/mail-config"

// Wachtwoord-reset voor klanten (storefront). Admin-gebruikers krijgen een
// link naar de admin-resetpagina.
export default async function passwordResetMail({
  event: { data },
  container,
}: SubscriberArgs<{ entity_id: string; actor_type: string; token: string; metadata?: Record<string, unknown> | null }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!MAILS_ENABLED) {
    logger.info("Wachtwoord-resetmail overgeslagen (RESEND_API_KEY ontbreekt)")
    return
  }
  const email = data.entity_id
  const token = encodeURIComponent(data.token)
  // De storefront geeft de taal mee; het verzoek is openbaar, dus alleen bekende waarden tellen.
  const lang = data.actor_type === "customer" ? mailMarket(data.metadata) : "nl"
  const resetUrl =
    data.actor_type === "customer"
      ? `${STOREFRONT_URL}/${lang}/wachtwoord-herstellen?token=${token}&email=${encodeURIComponent(email)}`
      : `${(process.env.MEDUSA_BACKEND_URL || "https://api.rcchoice.nl").replace(/\/+$/, "")}/app/reset-password?token=${token}&email=${encodeURIComponent(email)}`

  const notification = container.resolve(Modules.NOTIFICATION)
  await notification.createNotifications({
    to: email,
    channel: "email",
    template: "password-reset",
    trigger_type: "auth.password_reset",
    resource_type: data.actor_type,
    data: { lang, reset_url: resetUrl, shop_url: data.actor_type === "customer" ? shopUrl(lang) : null },
  })
}

export const config: SubscriberConfig = { event: "auth.password_reset" }
