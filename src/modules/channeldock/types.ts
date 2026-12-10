// Interne types voor de ChannelDock-koppeling. Bewust los van de ChannelDock-veldnamen
// (publieke docs: docs.channeldock.com): de vertaling zit alleen in client.ts.

export type CdOrderLine = { sku: string; ean: string; title: string; quantity: number; unit_price: number; weight_g?: number | null }

export type CdAddress = {
  first_name: string
  last_name: string
  company?: string | null
  address_1: string
  address_2?: string | null
  postal_code: string
  city: string
  country_code: string // ISO-2, hoofdletters
  phone?: string | null
}

export type CdOrderInput = {
  /** Unieke externe referentie = Medusa-order-id. Hierop dedupliceren we. */
  reference: string
  display_id: number | string | null
  email: string
  currency: string
  created_at: string
  shipping_address: CdAddress
  billing_address: CdAddress
  lines: CdOrderLine[]
  shipping_total: number
  total: number
}

export type CdOrderRef = {
  id: string
  status?: string | null
  shipped?: boolean
  /** EAN's die ChannelDock niet herkende; de order staat dan on-hold (unrecognized_product_policy=hold_order). */
  failed_eans?: string[]
}

/** Eén voorraadregel zoals ChannelDock die per locatie/soort teruggeeft (genormaliseerd). */
export type CdStockRecord = {
  sku: string // EAN (bij ons is SKU = EAN)
  location: string // naam van het fulfilmentcenter, bv. "E-Freight"
  stock: number // vrij (available_stock)
  reserved?: number // al toegewezen aan orders (ChannelDock rekent dit al in available_stock)
}

export type CdShipmentEvent = {
  event_id: string | null
  order_reference: string // Medusa-order-id (onze reference)
  shipment_id: string
  tracking_number: string | null
  tracking_url: string | null
  carrier: string | null
}

export interface ChannelDockClient {
  findOrderByReference(reference: string): Promise<CdOrderRef | null>
  createOrder(input: CdOrderInput): Promise<CdOrderRef>
  getOrder(id: string): Promise<CdOrderRef | null>
  cancelOrder(id: string): Promise<void>
  getStock(skus: string[]): Promise<CdStockRecord[]>
}
