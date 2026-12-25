import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MAILS_ENABLED, STOREFRONT_URL, mailMarket, marketPath, shopUrl } from "./mail-config"

/**
 * Verzendbevestiging met track & trace (in de taal van de klant) voor één fulfilment.
 * Gebruikt door de subscriber (shipment.created) en door de ChannelDock-webhook wanneer
 * de tracking later binnenkomt dan de verzending (RC-7). De idempotency-key bepaalt de aanroeper.
 * Geeft terug of er een mail is aangemaakt.
 */
export async function sendShipmentMail(container: MedusaContainer, fulfillmentId: string, idempotencyKey: string): Promise<boolean> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!MAILS_ENABLED) {
    logger.info(`Verzendbevestiging overgeslagen (RESEND_API_KEY ontbreekt) voor ${fulfillmentId}`)
    return false
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [fulfillment] } = await query.graph({
    entity: "fulfillment",
    fields: [
      "id", "labels.tracking_number", "labels.tracking_url",
      "order.id", "order.metadata", "order.display_id", "order.email",
      "order.shipping_address.first_name", "order.shipping_address.country_code",
      "order.customer.has_account",
    ],
    filters: { id: fulfillmentId },
  })
  const order = (fulfillment as any)?.order
  if (!order?.email) {
    logger.warn(`Verzendbevestiging: geen order/e-mail bij fulfillment ${fulfillmentId}`)
    return false
  }
  const labels = (fulfillment as any).labels ?? []
  const cc = marketPath(order.metadata, order.shipping_address?.country_code)
  await container.resolve(Modules.NOTIFICATION).createNotifications({
    to: order.email,
    channel: "email",
    template: "shipment-created",
    trigger_type: "shipment.created",
    resource_id: fulfillmentId,
    resource_type: "fulfillment",
    idempotency_key: idempotencyKey,
    data: {
      lang: mailMarket(order.metadata),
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
  return true
}
