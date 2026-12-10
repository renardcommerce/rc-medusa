// Alle instellingen voor ChannelDock komen uit env. Zonder CHANNELDOCK_ENABLED=true
// doet de koppeling niets (subscribers, job en webhook zijn no-op).

export type ChannelDockConfig = {
  enabled: boolean
  apiUrl: string
  apiKey?: string
  apiSecret?: string
  webhookSecret?: string
  /** Naam van de ChannelDock-voorraadlocatie die als "vrij E-Freight" telt. */
  stockLocationName: string
  /** Naam van de Medusa-voorraadlocatie (zie scripts/voorraad-efreight.ts). */
  medusaLocationName: string
  /** Veiligheidsmarge: zoveel stuks minder doorzetten dan vrij (tegen race met bol). */
  stockBuffer: number
  /** Voorraadsync apart aan/uit, ook als orders al lopen. */
  stockSyncEnabled: boolean
  /** Fase 1: interne mail per nieuwe webshoporder "toewijzen aan E-Freight". Alleen actief als de koppeling aan staat. */
  assignAlert: boolean
  assignAlertTo: string
}

export function readChannelDockConfig(env: NodeJS.ProcessEnv = process.env): ChannelDockConfig {
  const buffer = Number(env.CHANNELDOCK_STOCK_BUFFER ?? 0)
  return {
    enabled: env.CHANNELDOCK_ENABLED === "true",
    apiUrl: (env.CHANNELDOCK_API_URL || "https://channeldock.com/portal/api/v2/seller").replace(/\/+$/, ""),
    apiKey: env.CHANNELDOCK_API_KEY || undefined,
    apiSecret: env.CHANNELDOCK_API_SECRET || undefined,
    webhookSecret: env.CHANNELDOCK_WEBHOOK_SECRET || undefined,
    stockLocationName: env.CHANNELDOCK_STOCK_LOCATION || "E-Freight",
    medusaLocationName: env.MEDUSA_STOCK_LOCATION || "E-Freight",
    stockBuffer: Number.isInteger(buffer) && buffer >= 0 ? buffer : 0,
    stockSyncEnabled: env.CHANNELDOCK_STOCK_SYNC === "true",
    // Standaard aan (fase 1), maar doet pas iets als CHANNELDOCK_ENABLED=true. Fase 2: op false.
    assignAlert: env.CHANNELDOCK_ASSIGN_ALERT !== "false",
    assignAlertTo: (env.CHANNELDOCK_ASSIGN_ALERT_TO || "service@renardcommerce.com").trim(),
  }
}

/** Klaar om echte calls te doen? Vlag aan én sleutels aanwezig. */
export function isChannelDockReady(c: ChannelDockConfig): boolean {
  return c.enabled && !!c.apiKey && !!c.apiSecret
}
