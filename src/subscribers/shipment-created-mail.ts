import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MAILS_ENABLED, STOREFRONT_URL, countryPath, shopUrl } from "../lib/mail-config"

// Verzendbevestiging met track & trace (NL).
export default async function shipmentCreatedMail({
  event: { data },
  container,
}: SubscriberArgs<{ id: string; no_notification?: boolean }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (data.no_notification) return
  if (!MAILS_ENABLED) {
    logger.info(`Verzendbevestiging overgeslagen (RESEND_API_KEY ontbreekt) voor ${data.id}`)
    return
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [fulfillment] } = await query.graph({
    entity: "fulfillment",
    fields: [
      "id", "labels.tracking_number", "labels.tracking_url",
      "order.id", "order.display_id", "order.email",
      "order.shipping_address.first_name", "order.shipping_address.country_code",
      "order.customer.has_account",
    ],
    filters: { id: data.id },
  })
  const order = (fulfillment as any)?.order
  if (!order?.email) {
    logger.warn(`Verzendbevestiging: geen order/e-mail bij fulfillment ${data.id}`)
    return
  }
  const labels = (fulfillment as any).labels ?? []
  const cc = countryPath(order.shipping_address?.country_code)
  const notification = container.resolve(Modules.NOTIFICATION)
  await notification.createNotifications({
    to: order.email,
    channel: "email",
    template: "shipment-created",
    trigger_type: "shipment.created",
    resource_id: data.id,
    resource_type: "fulfillment",
    idempotency_key: `shipment-created-${data.id}`,
    data: {
      display_id: order.display_id,
      first_name: order.shipping_address?.first_name,
      tracking_numbers: labels.map((l: any) => l?.tracking_number).filter(Boolean),
      tracking_urls: labels.map((l: any) => l?.tracking_url).filter(Boolean),
      shop_url: shopUrl(cc),
      order_url: order.customer?.has_account
        ? `${STOREFRONT_URL}/${cc}/account/orders/details/${order.id}`
        : null,
    },
  })
}

export const config: SubscriberConfig = { event: "shipment.created" }
