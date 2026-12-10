import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { handleOrderCanceled, handleOrderPlaced } from "../modules/channeldock/handlers"
import { getChannelDockClient } from "../modules/channeldock/runtime"

// Order → ChannelDock (idempotent) en annulering. Uit zolang CHANNELDOCK_ENABLED != true.
// Mislukt een sync, dan pakt de job channeldock-orders hem later alsnog op.
export default async function channelDockOrder({ event: { name, data }, container }: SubscriberArgs<{ id: string }>) {
  const client = getChannelDockClient(container)
  if (!client) return
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    if (name === "order.canceled") {
      const r = await handleOrderCanceled(container, data.id, client)
      logger.info(`[channeldock] annulering ${data.id}: ${JSON.stringify(r)}`)
      if (r.action === "skipped" && r.reason === "already_shipped") {
        logger.warn(`[channeldock] ${data.id} is al verzonden door E-Freight — annulering NIET doorgezet, handmatig afhandelen (retour).`)
      }
      if (r.action === "manual") {
        logger.warn(`[channeldock] ${data.id}: ${r.message}`)
      }
    } else {
      const r = await handleOrderPlaced(container, data.id, client)
      logger.info(`[channeldock] order ${data.id}: ${JSON.stringify(r)}`)
    }
  } catch (e: any) {
    logger.error(`[channeldock] ${name} ${data.id} mislukt: ${e?.message ?? e} (job probeert opnieuw)`)
  }
}

export const config: SubscriberConfig = { event: ["order.placed", "order.canceled"] }
