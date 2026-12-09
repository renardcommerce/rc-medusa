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

describe("Mollie-provider: betaling aanmaken per methode", () => {
  function makeWith(method: string, fallbackMethod?: string) {
    const logger = { warn: jest.fn(), info: jest.fn(), error: jest.fn() } as any
    const service = new MollieProviderService({ logger } as any, {
      apiKey: "test_dummy_key_for_unit_tests_only_xx",
      method,
      fallbackMethod,
      providerId: method,
      backendUrl: "https://api.example.test",
      storefrontUrl: "https://shop.example.test",
    })
    const created = {
      id: "tr_new",
      status: "open",
      method,
      mode: "test",
      amount: { value: "18.95", currency: "EUR" },
      getCheckoutUrl: () => "https://www.mollie.com/checkout/x",
    }
    const client = { payments: { create: jest.fn().mockResolvedValue(created) } }
    ;(service as any).client_ = client
    return { service, client, logger }
  }
  const input = {
    amount: 18.95,
    currency_code: "eur",
    data: { session_id: "payses_1", cart_id: "cart_01ABC", country_code: "be" },
  } as any

  it.each(["ideal", "bancontact", "creditcard", "applepay", "paypal"])(
    "maakt een %s-betaling met webhook en terugkeer-URL",
    async (method) => {
      const { service, client } = makeWith(method)
      const out = await service.initiatePayment(input)
      expect(client.payments.create).toHaveBeenCalledTimes(1)
      expect(client.payments.create.mock.calls[0][0]).toMatchObject({
        method,
        amount: { currency: "EUR", value: "18.95" },
        webhookUrl: `https://api.example.test/hooks/payment/mollie_${method}`,
        redirectUrl: "https://shop.example.test/be/checkout/mollie?cart_id=cart_01ABC",
        locale: "nl_BE",
      })
      expect(out.status).toBe("pending")
    }
  )

  it("Google Pay: eerst googlepay", async () => {
    const { service, client } = makeWith("googlepay", "creditcard")
    await service.initiatePayment(input)
    expect(client.payments.create).toHaveBeenCalledTimes(1)
    expect(client.payments.create.mock.calls[0][0].method).toBe("googlepay")
  })

  it("Google Pay: valt terug op creditcard als Mollie de methode weigert", async () => {
    const { service, client, logger } = makeWith("googlepay", "creditcard")
    const rejected = Object.assign(new Error("The payment method is invalid"), {
      statusCode: 422,
      field: "method",
    })
    client.payments.create.mockReset()
    client.payments.create
      .mockRejectedValueOnce(rejected)
      .mockResolvedValueOnce({
        id: "tr_cc",
        status: "open",
        method: "creditcard",
        mode: "test",
        amount: { value: "18.95", currency: "EUR" },
        getCheckoutUrl: () => "https://www.mollie.com/checkout/cc",
      })

    const out = await service.initiatePayment(input)
    expect(client.payments.create).toHaveBeenCalledTimes(2)
    expect(client.payments.create.mock.calls[1][0].method).toBe("creditcard")
    expect(out.data).toMatchObject({ id: "tr_cc", checkout_url: "https://www.mollie.com/checkout/cc" })
    expect(logger.warn).toHaveBeenCalled()
  })

  it("andere fouten worden niet gemaskeerd door de terugval", async () => {
    const { service, client } = makeWith("googlepay", "creditcard")
    client.payments.create.mockReset()
    client.payments.create.mockRejectedValueOnce(
      Object.assign(new Error("Unauthorized"), { statusCode: 401 })
    )
    await expect(service.initiatePayment(input)).rejects.toThrow("Unauthorized")
    expect(client.payments.create).toHaveBeenCalledTimes(1)
  })

  it("zonder terugval wordt een geweigerde methode gewoon een fout", async () => {
    const { service, client } = makeWith("paypal")
    client.payments.create.mockReset()
    client.payments.create.mockRejectedValueOnce(
      Object.assign(new Error("invalid method"), { statusCode: 422, field: "method" })
    )
    await expect(service.initiatePayment(input)).rejects.toThrow("invalid method")
  })
})
