import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { META_CD_ORDER_ID, META_CD_SHIPMENTS, decideShipment, parseShipmentEvent, pickTrackingTarget } from "../logic"

// RC-7 (11-12): ChannelDock stuurde twee keer shipment.created voor dezelfde order.
//  1) 16:39 label #13679064, "GEEN VERZENDREGEL", remote_label_id "0", prijs 0, geen tracking.
//     Oude code: fulfilment + verzendmail ZONDER track & trace.
//  2) 17:02 label #13679634 (extra zending), echte vervoerder, prijs 6,95.
//     Oude code: skip "already_processed" (alles al verzonden) → echte tracking nooit in Medusa.
// De velden tot en met prijs/methode komen uit de ChannelDock-webhooklog; de rest (tracking,
// URL) is niet zichtbaar voor de seller en is hier aangevuld in de vorm van het docs-voorbeeld.
// Het trackingnummer is NEP.
const ORDER_ID = "order_01M9JWEHWN8Z3Q2VHJDRNR0EZE"
const TRACK = "3SRCTEST0007"
const rc7Payload1 = {
  event: "shipment.created",
  payload: {
    id: 13679064, shipment_method_id: 321871, api_id: 0, seller_id: 5323, order_id: 28250057,
    remote_order_id: ORDER_ID, seq_order_id: "RC-7", status: "registered", remote_label_id: "0", price: 0,
    shipment_method: "GEEN VERZENDREGEL", carrier_code: "", track_and_trace: "", track_and_traces: [], track_and_trace_url: "",
    order_products: [{ ean: "8720648987014", quantity: 1 }],
  },
}
const rc7Payload2 = {
  event: "shipment.created",
  payload: {
    id: 13679634, shipment_method_id: 308458, api_id: 0, seller_id: 5323, order_id: 28250057,
    remote_order_id: ORDER_ID, seq_order_id: "RC-7", status: "registered", remote_label_id: "0f54c53a-aeb0-4ff9-9e1d-f8a1dfb5911f", price: 6.95,
    shipment_method: "PostNL Pakket NL", carrier_code: "postnl", track_and_trace: TRACK, track_and_traces: [TRACK],
    track_and_trace_url: `https://jouw.postnl.nl/track-and-trace/${TRACK}`,
    order_products: [{ ean: "EXTRA_SHIPMENT", quantity: 1 }],
  },
}

// ---------- Nep-Medusa ------------------------------------------------------------
const mock = {
  fulfillWf: jest.fn(),
  shipWf: jest.fn(),
}
jest.mock("@medusajs/medusa/core-flows", () => ({
  createOrderFulfillmentWorkflow: () => ({ run: (a: any) => mock.fulfillWf(a) }),
  createOrderShipmentWorkflow: () => ({ run: (a: any) => mock.shipWf(a) }),
  batchInventoryItemLevelsWorkflow: () => ({ run: jest.fn() }),
}))
jest.mock("../../../lib/mail-config", () => ({
  ...jest.requireActual("../../../lib/mail-config"),
  MAILS_ENABLED: true,
}))
// eslint-disable-next-line import/first
import { handleShipment } from "../handlers"

type Ful = { id: string; created_at: string; shipped_at: string | null; canceled_at: null; labels: { id: string; tracking_number: string; tracking_url: string }[] }

function nepMedusa(start: { fulfilled: boolean; fulfillments: Ful[]; done: string[] }) {
  const state = {
    order: {
      id: ORDER_ID, display_id: 7, status: "pending", email: "testklant@example.invalid",
      metadata: { [META_CD_ORDER_ID]: "28250057", [META_CD_SHIPMENTS]: [...start.done] } as Record<string, unknown>,
      items: [{ id: "ordli_1", quantity: 1, detail: { quantity: 1, fulfilled_quantity: start.fulfilled ? 1 : 0 } }],
      payment_collections: [{ status: "completed" }],
      shipping_address: { first_name: "Test", country_code: "nl" },
    },
    fulfillments: start.fulfillments,
    mails: [] as { key: string; tracking: string[] }[],
    subscriberMails: [] as string[], // shipment.created-event zonder no_notification → subscriber mailt
    labelUpdates: 0,
    failMail: false,
  }
  mock.fulfillWf.mockImplementation(async ({ input }: any) => {
    const f: Ful = { id: `ful_new_${state.fulfillments.length}`, created_at: new Date().toISOString(), shipped_at: null, canceled_at: null, labels: input.labels.map((l: any, i: number) => ({ id: `lbl_${i}`, ...l })) }
    state.fulfillments.push(f)
    state.order.items[0].detail.fulfilled_quantity = 1
    return { result: f }
  })
  mock.shipWf.mockImplementation(async ({ input }: any) => {
    const f = state.fulfillments.find((x) => x.id === input.fulfillment_id)!
    f.shipped_at = new Date().toISOString()
    state.subscriberMails.push(f.id)
  })
  const services: Record<string, any> = {
    [ContainerRegistrationKeys.LOGGER]: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    [Modules.LOCKING]: { execute: (_k: string, fn: () => any) => fn() },
    [Modules.ORDER]: {
      retrieveOrder: async () => ({ id: ORDER_ID, metadata: state.order.metadata }),
      updateOrders: async ([u]: any) => { state.order.metadata = u.metadata },
    },
    [Modules.FULFILLMENT]: {
      retrieveFulfillment: async (id: string) => state.fulfillments.find((f) => f.id === id),
      updateFulfillment: async (id: string, data: any) => {
        state.labelUpdates++
        const f = state.fulfillments.find((x) => x.id === id)!
        // Zoals Medusa: de lijst wordt vervangen; {id} = bestaand label houden.
        f.labels = data.labels.map((l: any, i: number) => ("tracking_number" in l ? { id: `lbl_new_${i}`, ...l } : f.labels.find((x) => x.id === l.id)!))
      },
    },
    [Modules.NOTIFICATION]: {
      createNotifications: async (n: any) => {
        if (state.failMail) throw new Error("Resend tijdelijk stuk")
        if (!state.mails.some((m) => m.key === n.idempotency_key)) state.mails.push({ key: n.idempotency_key, tracking: n.data.tracking_numbers })
      },
    },
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity, fields, filters }: any) => {
        if (entity === "fulfillment") {
          const f = state.fulfillments.find((x) => x.id === filters.id)!
          return { data: [{ ...f, order: { id: ORDER_ID, display_id: 7, email: state.order.email, shipping_address: state.order.shipping_address, customer: { has_account: true } } }] }
        }
        if (fields.some((x: string) => x.startsWith("fulfillments."))) return { data: [{ id: ORDER_ID, fulfillments: state.fulfillments }] }
        return { data: [JSON.parse(JSON.stringify(state.order))] }
      },
    },
  }
  return { state, container: { resolve: (k: string) => services[k] } as any }
}

const ev1 = parseShipmentEvent(rc7Payload1)!
const ev2 = parseShipmentEvent(rc7Payload2)!

beforeEach(() => jest.clearAllMocks())

describe("RC-7: zending zonder label → parkeren; echte zending → tracking + dan pas mail", () => {
  it("payload 1 (GEEN VERZENDREGEL) heeft geen tracking; payload 2 wel", () => {
    expect(ev1).toMatchObject({ order_reference: ORDER_ID, shipment_id: "13679064", tracking_number: null, tracking_url: null })
    expect(ev2).toMatchObject({ order_reference: ORDER_ID, shipment_id: "13679634", tracking_number: TRACK, carrier: "postnl" })
    const o = { status: "pending", metadata: { [META_CD_ORDER_ID]: "28250057" } }
    expect(decideShipment(o, ev1)).toEqual({ action: "park", reason: "no_tracking" })
    expect(decideShipment(o, ev2)).toEqual({ action: "create" })
  })

  it("nieuwe flow: payload 1 → niets; payload 2 → fulfilment met tracking + verzendmail; herhaling → niets", async () => {
    const { state, container } = nepMedusa({ fulfilled: false, fulfillments: [], done: [] })

    expect(await handleShipment(container, ev1)).toEqual({ action: "parked", reason: "no_tracking" })
    expect(mock.fulfillWf).not.toHaveBeenCalled()
    expect(state.subscriberMails).toEqual([])
    expect(state.order.metadata[META_CD_SHIPMENTS]).toEqual([]) // geparkeerd = niet als verwerkt onthouden

    const r = await handleShipment(container, ev2)
    expect(r).toMatchObject({ action: "created" })
    expect(mock.fulfillWf.mock.calls[0][0].input.labels).toEqual([{ tracking_number: TRACK, tracking_url: rc7Payload2.payload.track_and_trace_url, label_url: "" }])
    expect(mock.fulfillWf.mock.calls[0][0].input.no_notification).toBe(true)
    expect(mock.shipWf.mock.calls[0][0].input.labels[0].tracking_number).toBe(TRACK) // → subscriber mailt mét tracking
    expect(state.subscriberMails).toHaveLength(1)
    expect(state.order.metadata[META_CD_SHIPMENTS]).toEqual(["13679634"])

    // ChannelDock stuurt opnieuw (beide) → geen tweede fulfilment of mail
    expect(await handleShipment(container, ev2)).toEqual({ action: "skip", reason: "already_processed" })
    expect(await handleShipment(container, ev1)).toEqual({ action: "parked", reason: "no_tracking" })
    expect(mock.fulfillWf).toHaveBeenCalledTimes(1)
    expect(state.subscriberMails).toHaveLength(1)
  })

  it("oude stand RC-7 (verzonden zonder tracking): payload 2 → tracking aan die fulfilment + één mail met track & trace", async () => {
    const oud: Ful = { id: "ful_01M9JZJAPEJ0AKHRA86GTP0717", created_at: "2026-12-11T16:39:18Z", shipped_at: "2026-12-11T16:39:18Z", canceled_at: null, labels: [] }
    const { state, container } = nepMedusa({ fulfilled: true, fulfillments: [oud], done: ["13679064"] })

    const r = await handleShipment(container, ev2)
    expect(r).toEqual({ action: "tracking_added", fulfillment_id: oud.id, mailed: true })
    expect(mock.fulfillWf).not.toHaveBeenCalled()
    expect(mock.shipWf).not.toHaveBeenCalled() // al verzonden: niet opnieuw verzenden
    expect(state.fulfillments[0].labels.map((l) => l.tracking_number)).toEqual([TRACK])
    expect(state.mails).toEqual([{ key: `shipment-tracking-${oud.id}-13679634`, tracking: [TRACK] }])
    expect(state.order.metadata[META_CD_SHIPMENTS]).toEqual(["13679064", "13679634"])

    expect(await handleShipment(container, ev2)).toEqual({ action: "skip", reason: "already_processed" })
    expect(state.mails).toHaveLength(1)
    expect(state.labelUpdates).toBe(1)
  })

  it("mail mislukt → ChannelDock probeert opnieuw → geen tweede label, mail gaat alsnog (één keer)", async () => {
    const oud: Ful = { id: "ful_oud", created_at: "2026-12-11T16:39:18Z", shipped_at: "2026-12-11T16:39:18Z", canceled_at: null, labels: [] }
    const { state, container } = nepMedusa({ fulfilled: true, fulfillments: [oud], done: [] })
    state.failMail = true
    await expect(handleShipment(container, ev2)).rejects.toThrow("Resend")
    expect(state.order.metadata[META_CD_SHIPMENTS]).toEqual([]) // niet als verwerkt → retry mag
    state.failMail = false
    expect(await handleShipment(container, ev2)).toMatchObject({ action: "tracking_added", mailed: true })
    expect(state.labelUpdates).toBe(1)
    expect(state.fulfillments[0].labels).toHaveLength(1)
    expect(state.mails).toHaveLength(1)
  })
})

describe("herstelscript RC-7 (echte stand: 13679634 staat al als verwerkt)", () => {
  const oud = (): Ful => ({ id: "ful_01M9JZJAPEJ0AKHRA86GTP0717", created_at: "2026-12-11T16:39:18Z", shipped_at: "2026-12-11T16:39:18Z", canceled_at: null, labels: [] })
  it("webhook-replay alleen → skip; herstel zonder mail → tracking erbij, GEEN mail", async () => {
    const { state, container } = nepMedusa({ fulfilled: true, fulfillments: [oud()], done: ["13679064", "13679634"] })
    expect(await handleShipment(container, ev2)).toEqual({ action: "skip", reason: "already_processed" })
    const r = await handleShipment(container, ev2, { reprocess: true, mail: false })
    expect(r).toMatchObject({ action: "tracking_added", mailed: false })
    expect(state.fulfillments[0].labels.map((l) => l.tracking_number)).toEqual([TRACK])
    expect(state.mails).toEqual([])
    expect(state.order.metadata[META_CD_SHIPMENTS]).toEqual(["13679064", "13679634"]) // geen dubbele id
  })
  it("herstel zonder mail maakt nooit een nieuwe fulfilment (die zou via de subscriber toch mailen)", async () => {
    const { state, container } = nepMedusa({ fulfilled: false, fulfillments: [], done: [] })
    expect(await handleShipment(container, ev2, { reprocess: true, mail: false })).toEqual({ action: "skip", reason: "would_create_fulfillment" })
    expect(mock.fulfillWf).not.toHaveBeenCalled()
    expect(state.subscriberMails).toEqual([])
  })
})

describe("pickTrackingTarget", () => {
  const f = (id: string, created: string, extra: Partial<Ful> = {}): Ful => ({ id, created_at: created, shipped_at: created, canceled_at: null, labels: [], ...extra })
  it("nieuwste zonder tracking; geannuleerde tellen niet; extra pakket → nieuwste", () => {
    expect(pickTrackingTarget([f("a", "2026-12-01"), f("b", "2026-12-02")], "X")).toMatchObject({ fulfillment_id: "b", already_attached: false })
    expect(pickTrackingTarget([f("a", "2026-12-01"), f("b", "2026-12-02", { labels: [{ id: "l", tracking_number: "OUD", tracking_url: "" }] })], "X")).toMatchObject({ fulfillment_id: "a" })
    expect(pickTrackingTarget([f("a", "2026-12-01", { labels: [{ id: "l", tracking_number: "OUD", tracking_url: "" }] })], "X")).toMatchObject({ fulfillment_id: "a", already_attached: false })
    expect(pickTrackingTarget([{ ...f("a", "2026-12-01"), canceled_at: "2026-12-02" as any }], "X")).toEqual({ action: "skip", reason: "no_fulfillment" })
    expect(pickTrackingTarget([f("a", "2026-12-01", { labels: [{ id: "l", tracking_number: "X", tracking_url: "" }] })], "X")).toMatchObject({ fulfillment_id: "a", already_attached: true })
  })
})
