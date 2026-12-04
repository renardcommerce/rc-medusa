import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { DELIVERY_TIME, MAILS_ENABLED, STOREFRONT_URL, countryPath, returnsUrl, shopUrl } from "../lib/mail-config"

// Orderbevestiging (NL) via de Resend-notificatieprovider.
export default async function orderPlacedMail({ event: { data }, container }: SubscriberArgs<{ id: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!MAILS_ENABLED) {
    logger.info(`Orderbevestiging overgeslagen (RESEND_API_KEY ontbreekt) voor ${data.id}`)
    return
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [order] } = await query.graph({
    entity: "order",
    fields: [
      "id", "display_id", "email", "currency_code",
      "item_total", "shipping_total", "discount_total", "tax_total", "total",
      "items.title", "items.product_title", "items.quantity", "items.total",
      "shipping_address.first_name", "shipping_address.last_name", "shipping_address.address_1",
      "shipping_address.postal_code", "shipping_address.city", "shipping_address.country_code",
      "customer.has_account",
    ],
    filters: { id: data.id },
  })
  if (!order?.email) {
    logger.warn(`Orderbevestiging: order ${data.id} zonder e-mailadres`)
    return
  }
  const cc = countryPath(order.shipping_address?.country_code)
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
      display_id: order.display_id,
      first_name: order.shipping_address?.first_name,
      items: (order.items ?? []).map((i: any) => ({
        title: i?.product_title && i?.title && i.title !== "Standaard" ? `${i.product_title} (${i.title})` : i?.product_title ?? i?.title,
        quantity: i?.quantity,
        total: i?.total,
      })),
      item_total: order.item_total,
      shipping_total: order.shipping_total,
      discount_total: order.discount_total,
      tax_total: order.tax_total,
      total: order.total,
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
