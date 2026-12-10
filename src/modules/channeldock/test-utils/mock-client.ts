import type { CdOrderInput, CdOrderRef, CdStockRecord, ChannelDockClient } from "../types"

/** In-memory nep-ChannelDock: telt calls, kan vertragen/falen. Geen netwerk. */
export class MockChannelDock implements ChannelDockClient {
  orders = new Map<string, CdOrderRef & { input: CdOrderInput }>()
  calls = { find: 0, create: 0, cancel: 0, get: 0, stock: 0 }
  stock: CdStockRecord[] = []
  delayMs = 0
  failStock = false
  /** Simuleer partial_success: deze EAN's kent ChannelDock niet (order on-hold). */
  unknownEans: string[] = []
  private seq = 1000

  private wait() {
    return new Promise((r) => setTimeout(r, this.delayMs))
  }
  async findOrderByReference(ref: string) {
    this.calls.find++
    await this.wait()
    return [...this.orders.values()].find((o) => o.input.reference === ref) ?? null
  }
  async createOrder(input: CdOrderInput) {
    this.calls.create++
    await this.wait()
    const id = String(this.seq++)
    this.orders.set(id, { id, status: "open", shipped: false, input })
    const failed = input.lines.map((l) => l.ean).filter((e) => this.unknownEans.includes(e))
    return failed.length ? { id, status: "open", failed_eans: failed } : { id, status: "open" }
  }
  async getOrder(id: string) {
    this.calls.get++
    return this.orders.get(id) ?? null
  }
  async cancelOrder(id: string) {
    this.calls.cancel++
    const o = this.orders.get(id)
    if (o) o.status = "canceled"
  }
  async getStock() {
    this.calls.stock++
    if (this.failStock) throw new Error("ChannelDock niet bereikbaar")
    return this.stock
  }
}

/** Simpele mutex per sleutel, zoals de Medusa locking-module. */
export function makeLock() {
  const tails = new Map<string, Promise<unknown>>()
  return async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const prev = tails.get(key) ?? Promise.resolve()
    let release!: () => void
    const next = new Promise<void>((r) => (release = r))
    tails.set(key, prev.then(() => next))
    await prev
    try {
      return await fn()
    } finally {
      release()
    }
  }
}
