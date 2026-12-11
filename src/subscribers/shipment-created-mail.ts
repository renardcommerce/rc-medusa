import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { sendShipmentMail } from "../lib/shipment-mail"

// Verzendbevestiging met track & trace (NL).
export default async function shipmentCreatedMail({
  event: { data },
  container,
}: SubscriberArgs<{ id: string; no_notification?: boolean }>) {
  if (data.no_notification) return
  await sendShipmentMail(container, data.id, `shipment-created-${data.id}`)
}

export const config: SubscriberConfig = { event: "shipment.created" }
