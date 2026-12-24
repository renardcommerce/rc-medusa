import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { linkProductsToSalesChannelWorkflow } from "@medusajs/medusa/core-flows"

import { zonderVerkoopkanaal } from "../lib/verkoopkanaal"

/**
 * Draait één keer, vanzelf, tijdens `medusa db:migrate` (dus vóór de start van de nieuwe versie).
 * Koppelt gepubliceerde producten zonder verkoopkanaal aan het standaardkanaal van de winkel.
 * Zonder deze stap verdwijnen ze vanaf Medusa 2.25 uit de shop (zie src/lib/verkoopkanaal.ts).
 * Prijzen, voorraad en teksten blijven ongemoeid.
 */
export default async function koppelVerkoopkanaal({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: products } = await query.graph({ entity: "product", fields: ["id", "status", "sales_channels.id"] })
  const ids = zonderVerkoopkanaal(products as Parameters<typeof zonderVerkoopkanaal>[0])
  if (!ids.length) {
    logger.info("Verkoopkanaal: alle gepubliceerde producten zijn al gekoppeld.")
    return
  }

  const { data: stores } = await query.graph({ entity: "store", fields: ["default_sales_channel_id"] })
  const kanaal = stores[0]?.default_sales_channel_id
  // Liever een mislukte deploy (de oude versie blijft dan draaien) dan een shop met te weinig producten.
  if (!kanaal) throw new Error(`Verkoopkanaal: ${ids.length} producten zonder kanaal en geen standaardkanaal ingesteld.`)

  await linkProductsToSalesChannelWorkflow(container).run({ input: { id: kanaal, add: ids } })
  logger.info(`Verkoopkanaal: ${ids.length} van ${products.length} producten gekoppeld aan ${kanaal}.`)
}
