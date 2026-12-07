import createMollieClient, { MollieClient, Payment, PaymentMethod } from "@mollie/api-client"
import { AbstractPaymentProvider, MedusaError } from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/framework/types"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import {
  buildRedirectUrl,
  extractMolliePaymentId,
  mapMollieStatus,
  mapMollieWebhookAction,
  mollieLocale,
  toMollieAmount,
} from "./helpers"

export type MollieOptions = {
  /** Mollie API-key (test_… of live_…). Alleen via env, nooit in de repo. */
  apiKey: string
  /** Mollie-betaalmethode voor deze provider, bv. "ideal" of "bancontact". */
  method: string
  /**
   * Optioneel: methode als Mollie `method` weigert (HTTP 422 op het veld
   * "method"). Google Pay: volgens de docs loopt het via "creditcard" op de
   * Mollie-betaalpagina; "googlepay" proberen we eerst.
   */
  fallbackMethod?: string
  /** Provider-id zoals in medusa-config, bv. "ideal" -> webhook /hooks/payment/mollie_ideal. */
  providerId: string
  /** Publieke backend-URL voor de webhook, bv. https://api.rcchoice.nl */
  backendUrl: string
  /** Publieke storefront-URL voor de terugkeer na betalen, bv. https://shop.rcchoice.nl */
  storefrontUrl: string
  /** Omschrijving op het bankafschrift. */
  description?: string
}

type InjectedDependencies = { logger: Logger }

/** Weigert Mollie de gekozen methode? (422 op het veld "method".) */
function isMethodRejected(e: unknown) {
  const err = e as { statusCode?: number; field?: string } | null
  return err?.statusCode === 422 && err?.field === "method"
}

class MollieProviderService extends AbstractPaymentProvider<MollieOptions> {
  static identifier = "mollie"

  protected logger_: Logger
  protected options_: MollieOptions
  protected client_: MollieClient

  static validateOptions(options: Record<string, unknown>) {
    for (const key of ["apiKey", "method", "providerId", "backendUrl", "storefrontUrl"]) {
      if (!options?.[key]) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Mollie: optie "${key}" ontbreekt`
        )
      }
    }
  }

  constructor(container: InjectedDependencies, options: MollieOptions) {
    super(container, options)
    this.logger_ = container.logger
    this.options_ = options
    this.client_ = createMollieClient({ apiKey: options.apiKey })
  }

  private webhookUrl() {
    const base = this.options_.backendUrl.replace(/\/+$/, "")
    return `${base}/hooks/payment/mollie_${this.options_.providerId}`
  }

  private paymentId(data?: Record<string, unknown>) {
    const id = data?.id
    if (typeof id !== "string" || !id.startsWith("tr_")) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Mollie: geen geldig betaal-id in de payment session"
      )
    }
    return id
  }

  private toData(payment: Payment, extra: Record<string, unknown> = {}) {
    return {
      ...extra,
      id: payment.id,
      status: payment.status,
      method: payment.method,
      mode: payment.mode,
      amount: payment.amount,
      checkout_url: payment.getCheckoutUrl() ?? null,
    }
  }

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    const data = input.data ?? {}
    const sessionId = data.session_id as string | undefined
    const countryCode = data.country_code
    const cartId = data.cart_id

    const params = {
      amount: toMollieAmount(input.amount, input.currency_code),
      description: this.options_.description ?? "Bestelling RC CHOICE",
      redirectUrl: buildRedirectUrl(this.options_.storefrontUrl, countryCode, cartId),
      webhookUrl: this.webhookUrl(),
      locale: mollieLocale(countryCode) as any,
      metadata: { session_id: sessionId ?? null, cart_id: typeof cartId === "string" ? cartId : null },
    }

    let payment: Payment
    try {
      payment = await this.client_.payments.create({
        ...params,
        method: this.options_.method as PaymentMethod,
      })
    } catch (e) {
      const fallback = this.options_.fallbackMethod
      if (!fallback || !isMethodRejected(e)) {
        throw e
      }
      this.logger_.warn(
        `Mollie: methode "${this.options_.method}" geweigerd (${(e as Error).message}); val terug op "${fallback}"`
      )
      payment = await this.client_.payments.create({
        ...params,
        method: fallback as PaymentMethod,
      })
    }

    return {
      id: payment.id,
      status: mapMollieStatus(payment.status),
      data: this.toData(payment, {
        session_id: sessionId,
        country_code: countryCode,
        cart_id: cartId,
      }),
    }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    // Een Mollie-betaling kan niet van bedrag wijzigen: oude annuleren
    // (indien mogelijk) en een nieuwe aanmaken.
    const old = input.data?.id
    if (typeof old === "string" && old.startsWith("tr_")) {
      await this.client_.payments.cancel(old).catch(() => undefined)
    }
    const created = await this.initiatePayment({
      amount: input.amount,
      currency_code: input.currency_code,
      data: input.data,
      context: input.context,
    })
    return { status: created.status, data: created.data }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const payment = await this.client_.payments.get(this.paymentId(input.data))
    return { status: mapMollieStatus(payment.status), data: this.toData(payment, input.data) }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    // iDEAL en Bancontact zijn bij "paid" al afgeschreven: niets te capturen.
    const payment = await this.client_.payments.get(this.paymentId(input.data))
    if (payment.status !== "paid") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Mollie: betaling ${payment.id} is niet betaald (status ${payment.status})`
      )
    }
    return { data: this.toData(payment, input.data) }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const id = this.paymentId(input.data)
    const amount = input.data?.amount as { currency?: string } | undefined
    const refund = await this.client_.paymentRefunds.create({
      paymentId: id,
      amount: toMollieAmount(input.amount, amount?.currency ?? "EUR"),
    })
    return { data: { ...input.data, last_refund_id: refund.id, last_refund_status: refund.status } }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    const id = input.data?.id
    if (typeof id !== "string" || !id.startsWith("tr_")) {
      return { data: input.data }
    }
    const payment = await this.client_.payments.get(id)
    if (payment.isCancelable) {
      const canceled = await this.client_.payments.cancel(id)
      return { data: this.toData(canceled, input.data) }
    }
    return { data: this.toData(payment, input.data) }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return this.cancelPayment(input)
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const payment = await this.client_.payments.get(this.paymentId(input.data))
    return { status: mapMollieStatus(payment.status), data: this.toData(payment, input.data) }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    const payment = await this.client_.payments.get(this.paymentId(input.data))
    return { data: this.toData(payment, input.data) }
  }

  async getWebhookActionAndData(
    payload: ProviderWebhookPayload["payload"]
  ): Promise<WebhookActionResult> {
    // Mollie ondertekent webhooks niet: we vertrouwen de body niet, maar halen
    // de betaling zelf op bij Mollie met onze eigen API-key.
    const id = extractMolliePaymentId(payload)
    if (!id) {
      return { action: "not_supported" }
    }
    try {
      const payment = await this.client_.payments.get(id)
      const sessionId = (payment.metadata as Record<string, unknown> | null)?.session_id
      if (typeof sessionId !== "string") {
        return { action: "not_supported" }
      }
      return {
        action: mapMollieWebhookAction(payment.status),
        data: { session_id: sessionId, amount: Number(payment.amount.value) },
      }
    } catch (e) {
      this.logger_.warn(`Mollie webhook: betaling ${id} niet op te halen: ${(e as Error).message}`)
      return { action: "failed" }
    }
  }
}

export default MollieProviderService
