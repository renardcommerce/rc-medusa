import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { handleShipment } from "../modules/channeldock/handlers"
import { META_CD_SHIPMENTS } from "../modules/channeldock/logic"

/**
 * Herstel: trackingnummer van een ChannelDock-zending alsnog aan een order hangen (RC-7, 11-12).
 * Zelfde code als de webhook. Standaard DRY-RUN en NOOIT een mail, tenzij je "mail" meegeeft.
 *
 *   npx medusa exec ./src/scripts/channeldock-tracking-herstel.ts <order_id> <zending_id> <tracking> [tracking_url] [apply] [mail]
 *
 * - order_id:   Medusa-order-id (order_…)
 * - zending_id: ChannelDock-label-id (bv. 13679634)
 * - tracking:   trackingnummer van het echte label (uit ChannelDock of van het pakket)
 * - tracking_url: optioneel, moet met https:// beginnen
 * - apply: echt schrijven. mail: ook de verzendmail met track & trace sturen.
 */
export default async function channelDockTrackingHerstel({ container, args }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const list = args ?? []
  const flags = new Set(list.filter((a) => a === "apply" || a === "mail"))
  const [orderId, shipmentId, tracking, url] = list.filter((a) => a !== "apply" && a !== "mail")
  if (!orderId?.startsWith("order_") || !shipmentId || !tracking) {
    throw new Error("Gebruik: <order_id> <zending_id> <tracking> [tracking_url] [apply] [mail]")
  }
  const tracking_url = url && /^https:\/\//i.test(url) ? url : null
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [o] } = await query.graph({
    entity: "order",
    fields: ["id", "display_id", "status", "metadata", "fulfillments.id", "fulfillments.shipped_at", "fulfillments.canceled_at", "fulfillments.labels.tracking_number"],
    filters: { id: orderId },
  })
  if (!o) throw new Error(`Order ${orderId} niet gevonden`)
  const ful = ((o as any).fulfillments ?? []).map((f: any) => `${f.id} verzonden=${!!f.shipped_at} geannuleerd=${!!f.canceled_at} tracking=[${(f.labels ?? []).map((l: any) => l.tracking_number).join(",")}]`)
  logger.info(`[tracking-herstel] order #${(o as any).display_id} (${o.id}), status ${(o as any).status}`)
  logger.info(`[tracking-herstel] verwerkte zendingen: ${JSON.stringify((o as any).metadata?.[META_CD_SHIPMENTS] ?? [])}`)
  for (const line of ful) logger.info(`[tracking-herstel] fulfilment ${line}`)
  if (!flags.has("apply")) {
    logger.info(`[tracking-herstel] DRY-RUN: zou tracking ${tracking} van zending ${shipmentId} toevoegen${flags.has("mail") ? " en de verzendmail sturen" : " (zonder mail)"}. Voeg "apply" toe om te schrijven.`)
    return
  }
  const r = await handleShipment(
    container,
    { event_id: null, order_reference: o.id, shipment_id: String(shipmentId), tracking_number: tracking, tracking_url, carrier: null },
    { reprocess: true, mail: flags.has("mail") }
  )
  logger.info(`[tracking-herstel] resultaat: ${JSON.stringify(r)}`)
}
