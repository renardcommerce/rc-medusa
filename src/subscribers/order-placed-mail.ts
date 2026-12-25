import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { DELIVERY_TIME, MAILS_ENABLED, STOREFRONT_URL, mailMarket, marketPath, returnsUrl, shopUrl } from "../lib/mail-config"
import { ORDER_MAIL_FIELDS, orderMailItems, orderMailTotals } from "../lib/order-mail"

// Orderbevestiging (in de taal van de klant) via de Resend-notificatieprovider.
export default async function orderPlacedMail({ event: { data }, container }: SubscriberArgs<{ id: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!MAILS_ENABLED) {
    logger.info(`Orderbevestiging overgeslagen (RESEND_API_KEY ontbreekt) voor ${data.id}`)
    return
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [order] } = await query.graph({
    entity: "order",
    // Met regels, btw en kortingen: anders rekent Medusa geen totalen uit.
    fields: ORDER_MAIL_FIELDS,
    filters: { id: data.id },
  })
  if (!order?.email) {
    logger.warn(`Orderbevestiging: order ${data.id} zonder e-mailadres`)
    return
  }
  const cc = marketPath(order.metadata, order.shipping_address?.country_code)
  const notification = container.resolve(Modules.NOTIFICATION)
  await notification.createNotifications({
    to: order.email,
    channel: "email",
    template: "order-placed",
    trigger_type: "order.placed",
    resource_id: order.id,
    resource_type: "order",
    idempotency_key: `order-placed-${order.id}`,
    data: {
      lang: mailMarket(order.metadata),
      display_id: order.display_id,
      first_name: order.shipping_address?.first_name,
      items: orderMailItems((order as any).items),
      ...orderMailTotals(order as any),
      currency_code: order.currency_code,
      shipping_address: order.shipping_address,
      delivery_time: DELIVERY_TIME,
      returns_url: returnsUrl(cc),
      shop_url: shopUrl(cc),
      order_url: (order as any).customer?.has_account
        ? `${STOREFRONT_URL}/${cc}/account/orders/details/${order.id}`
        : null,
    },
  })
}

export const config: SubscriberConfig = { event: "order.placed" }
