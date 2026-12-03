import { AbstractNotificationProviderService, MedusaError } from "@medusajs/framework/utils"
import type {
  Logger,
  ProviderSendNotificationDTO,
  ProviderSendNotificationResultsDTO,
} from "@medusajs/framework/types"
import { Resend } from "resend"
import { renderTemplate } from "./templates"

export type ResendOptions = {
  /** Resend API-key. Alleen via env (RESEND_API_KEY). */
  apiKey: string
  /** Afzender, bv. "RC CHOICE <bestellingen@rcchoice.nl>" (domein moet geverifieerd zijn). */
  from: string
  /** Optioneel antwoordadres, bv. service@renardcommerce.com */
  replyTo?: string
}

class ResendNotificationProviderService extends AbstractNotificationProviderService {
  static identifier = "resend"

  protected logger_: Logger
  protected options_: ResendOptions
  protected client_: Resend

  static validateOptions(options: Record<string, unknown>) {
    for (const key of ["apiKey", "from"]) {
      if (!options?.[key]) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `Resend: optie "${key}" ontbreekt`)
      }
    }
  }

  constructor({ logger }: { logger: Logger }, options: ResendOptions) {
    super()
    this.logger_ = logger
    this.options_ = options
    this.client_ = new Resend(options.apiKey)
  }

  async send(notification: ProviderSendNotificationDTO): Promise<ProviderSendNotificationResultsDTO> {
    const content = notification.template
      ? renderTemplate(notification.template, (notification.data ?? {}) as Record<string, unknown>)
      : {
          subject: notification.content?.subject ?? "",
          html: notification.content?.html ?? "",
          text: notification.content?.text ?? "",
        }

    const { data, error } = await this.client_.emails.send(
      {
        from: notification.from || this.options_.from,
        to: notification.to,
        subject: content.subject,
        html: content.html,
        text: content.text,
        ...(this.options_.replyTo ? { replyTo: this.options_.replyTo } : {}),
      }
      // Dubbele mails worden voorkomen door de notification-module zelf
      // (idempotency_key per order/zending in de subscribers).
    )

    if (error) {
      this.logger_.error(`Resend: mail "${notification.template}" niet verstuurd: ${error.message}`)
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `Resend: ${error.message}`)
    }
    return { id: data?.id }
  }
}

export default ResendNotificationProviderService
