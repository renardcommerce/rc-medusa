import type { MedusaContainer } from "@medusajs/framework/types"
import { readChannelDockConfig } from "./config"
import type ChannelDockModuleService from "./service"
import type { ChannelDockClient } from "./types"

/** Client voor subscribers/jobs/route, of null als de koppeling uit staat. Nooit een exception bij "uit". */
export function getChannelDockClient(container: MedusaContainer): ChannelDockClient | null {
  if (!readChannelDockConfig().enabled) return null
  try {
    return container.resolve<ChannelDockModuleService>("channeldock").getClient()
  } catch {
    return null
  }
}
