import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { readChannelDockConfig } from "../../../modules/channeldock/config"
import { handleShipment } from "../../../modules/channeldock/handlers"
import { parseShipmentEvent, verifySignature } from "../../../modules/channeldock/logic"

// Webhook van ChannelDock: zending/tracking → Medusa. URL: https://api.rcchoice.nl/hooks/channeldock
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const cfg = readChannelDockConfig()
  if (!cfg.enabled || !cfg.webhookSecret) {
    res.status(404).json({ message: "Not found" })
    return
  }
  const raw = (req as any).rawBody as Buffer | string | undefined
  const sig = req.headers["x-channeldock-signature"] as string | undefined
  if (!raw || !verifySignature(raw, sig, cfg.webhookSecret)) {
    res.status(401).json({ message: "Ongeldige handtekening" })
    return
  }
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const ev = parseShipmentEvent(req.body)
  if (!ev) {
    // Niet voor de webshop (bv. bol-order) of geen zending: bevestigen zodat ChannelDock niet blijft herhalen.
    res.status(200).json({ ignored: true })
    return
  }
  try {
    const r = await handleShipment(req.scope, ev)
    logger.info(`[channeldock] zending ${ev.shipment_id} voor ${ev.order_reference}: ${JSON.stringify(r)}`)
    res.status(200).json(r)
  } catch (e: any) {
    logger.error(`[channeldock] zending ${ev.shipment_id} mislukt: ${e?.message ?? e}`)
    res.status(500).json({ message: "Verwerking mislukt" }) // ChannelDock mag opnieuw sturen: idempotent
  }
}
