import { BigNumber } from "@medusajs/framework/utils"
import MollieProviderService from "../service"

// Geen netwerk: de Mollie-client wordt vervangen door mocks.
function makeService() {
  const logger = { warn: jest.fn(), info: jest.fn(), error: jest.fn() } as any
  const service = new MollieProviderService({ logger } as any, {
    apiKey: "test_dummy_key_for_unit_tests_only_xx",
    method: "ideal",
    providerId: "ideal",
    backendUrl: "https://api.example.test",
    storefrontUrl: "https://shop.example.test",
  })
  const client = {
    payments: { get: jest.fn(), cancel: jest.fn() },
    paymentRefunds: { create: jest.fn() },
  }
  ;(service as any).client_ = client
  return { service, client }
}

const paidData = {
  id: "tr_FD3yRnoJ8cE2rcbYNabaJ",
  status: "paid",
  method: "ideal",
  mode: "test",
  amount: { value: "25.90", currency: "EUR" },
}

function molliePayment(status: string, isCancelable: boolean) {
  return {
    id: paidData.id,
    status,
    method: "ideal",
    mode: "test",
    amount: { value: "25.90", currency: "EUR" },
    isCancelable,
    getCheckoutUrl: () => null,
  }
}

describe("Mollie-provider: terugbetalen en annuleren", () => {
  it("volledige terugbetaling met ruwe Medusa-waarde { value, precision }", async () => {
    const { service, client } = makeService()
    client.paymentRefunds.create.mockResolvedValue({ id: "re_1", status: "pending" })

    const out = await service.refundPayment({
      amount: { value: "25.9", precision: 20 } as any,
      data: paidData,
    } as any)

    expect(client.paymentRefunds.create).toHaveBeenCalledWith({
      paymentId: paidData.id,
      amount: { currency: "EUR", value: "25.90" },
    })
    expect(out.data).toMatchObject({ last_refund_id: "re_1", last_refund_status: "pending" })
  })

  it("volledige terugbetaling met een BigNumber", async () => {
    const { service, client } = makeService()
    client.paymentRefunds.create.mockResolvedValue({ id: "re_2", status: "pending" })

    await service.refundPayment({ amount: new BigNumber(25.9), data: paidData } as any)

    expect(client.paymentRefunds.create).toHaveBeenCalledWith({
      paymentId: paidData.id,
      amount: { currency: "EUR", value: "25.90" },
    })
  })

  it("gedeeltelijke terugbetaling (BigNumber en number)", async () => {
    const { service, client } = makeService()
    client.paymentRefunds.create.mockResolvedValue({ id: "re_3", status: "pending" })

    await service.refundPayment({ amount: new BigNumber("10"), data: paidData } as any)
    await service.refundPayment({ amount: 6.95, data: paidData } as any)

    expect(client.paymentRefunds.create).toHaveBeenNthCalledWith(1, {
      paymentId: paidData.id,
      amount: { currency: "EUR", value: "10.00" },
    })
    expect(client.paymentRefunds.create).toHaveBeenNthCalledWith(2, {
      paymentId: paidData.id,
      amount: { currency: "EUR", value: "6.95" },
    })
  })

  it("terugbetaling zonder valuta in de data valt terug op EUR", async () => {
    const { service, client } = makeService()
    client.paymentRefunds.create.mockResolvedValue({ id: "re_4", status: "pending" })

    await service.refundPayment({
      amount: { value: "3", precision: 20 } as any,
      data: { id: paidData.id },
    } as any)

    expect(client.paymentRefunds.create).toHaveBeenCalledWith({
      paymentId: paidData.id,
      amount: { currency: "EUR", value: "3.00" },
    })
  })

  it("weigert een terugbetaling van 0 of een onleesbaar bedrag, zonder Mollie aan te roepen", async () => {
    const { service, client } = makeService()

    await expect(
      service.refundPayment({ amount: 0, data: paidData } as any)
    ).rejects.toThrow(/Ongeldig bedrag/)
    await expect(
      service.refundPayment({ amount: { foo: 1 } as any, data: paidData } as any)
    ).rejects.toThrow(/Ongeldig bedrag voor Mollie: \{"foo":1\}/)
    expect(client.paymentRefunds.create).not.toHaveBeenCalled()
  })

  it("annuleren van een open betaling annuleert bij Mollie", async () => {
    const { service, client } = makeService()
    client.payments.get.mockResolvedValue(molliePayment("open", true))
    client.payments.cancel.mockResolvedValue(molliePayment("canceled", false))

    const out = await service.cancelPayment({ data: paidData } as any)

    expect(client.payments.cancel).toHaveBeenCalledWith(paidData.id)
    expect(out.data).toMatchObject({ id: paidData.id, status: "canceled" })
  })

  it("annuleren van een al betaalde betaling gooit niet en annuleert niets", async () => {
    const { service, client } = makeService()
    client.payments.get.mockResolvedValue(molliePayment("paid", false))

    const out = await service.cancelPayment({ data: paidData } as any)

    expect(client.payments.cancel).not.toHaveBeenCalled()
    expect(out.data).toMatchObject({ id: paidData.id, status: "paid" })
  })

  it("annuleren zonder Mollie-id is een no-op", async () => {
    const { service, client } = makeService()
    const out = await service.cancelPayment({ data: {} } as any)
    expect(client.payments.get).not.toHaveBeenCalled()
    expect(out.data).toEqual({})
  })
})
