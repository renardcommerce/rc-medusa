import { HttpChannelDockClient } from "./client"
import { isChannelDockReady, readChannelDockConfig, type ChannelDockConfig } from "./config"
import type { ChannelDockClient } from "./types"

/** Medusa-module "channeldock": levert config + client. Alleen geregistreerd met CHANNELDOCK_ENABLED=true. */
export default class ChannelDockModuleService {
  private config: ChannelDockConfig
  private client: ChannelDockClient | null
  constructor() {
    this.config = readChannelDockConfig()
    this.client = isChannelDockReady(this.config)
      ? new HttpChannelDockClient({ apiUrl: this.config.apiUrl, apiKey: this.config.apiKey!, apiSecret: this.config.apiSecret! })
      : null
  }
  getConfig() {
    return this.config
  }
  /** null als vlag uit of sleutels ontbreken. */
  getClient() {
    return this.client
  }
}
