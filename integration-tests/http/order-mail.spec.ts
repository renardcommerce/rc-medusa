import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createOrderWorkflow,
  createRegionsWorkflow,
  createTaxRegionsWorkflow,
} from "@medusajs/medusa/core-flows"
import { ORDER_MAIL_FIELDS, orderMailItems, orderMailTotals } from "../../src/lib/order-mail"

jest.setTimeout(120 * 1000)

// Bug 7-12-2026: de orderbevestiging toonde € 0,00 per regel en "1×", omdat
// query.graph zonder regels/btw/kortingen geen totalen uitrekent. Deze test
// haalt een echte order op met dezelfde velden als de mail.
medusaIntegrationTestRunner({
  inApp: true,
  env: {},
  testSuite: ({ getContainer }) => {
    describe("Orderbevestiging: bedragen en aantallen", () => {
      it("geeft aantal 2 en echte totalen (geen 0,00)", async () => {
        const container = getContainer()

        const {
          result: [region],
        } = await createRegionsWorkflow(container).run({
          input: {
            regions: [
              { name: "Netherlands", currency_code: "eur", countries: ["nl"], automatic_taxes: true, is_tax_inclusive: true },
            ],
          },
        })
        await createTaxRegionsWorkflow(container).run({
          input: [{ country_code: "nl", provider_id: "tp_system", default_tax_rate: { name: "NL21", code: "NL21", rate: 21 } }],
        })

        const { result: created } = await createOrderWorkflow(container).run({
          input: {
            region_id: region.id,
            email: "klant@example.test",
            currency_code: "eur",
            items: [
              { title: "Standaard", product_title: "Micro HDMI kabel", quantity: 2, unit_price: 18.95, is_tax_inclusive: true },
            ],
            shipping_address: { first_name: "Test", country_code: "nl", postal_code: "1234AB", city: "Utrecht", address_1: "Teststraat 1" },
          } as any,
        })

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const {
          data: [order],
        } = await query.graph({ entity: "order", fields: ORDER_MAIL_FIELDS, filters: { id: created.id } })

        const items = orderMailItems((order as any).items)
        const totals = orderMailTotals(order as any)

        expect(items).toHaveLength(1)
        expect(items[0].title).toBe("Micro HDMI kabel")
        expect(items[0].quantity).toBe(2)
        expect(items[0].total).toBeCloseTo(37.9, 2)
        expect(totals.item_total).toBeCloseTo(37.9, 2)
        expect(totals.total).toBeCloseTo(37.9, 2)
        // 21% btw zit in de prijs: 37,90 - 37,90 / 1,21 = 6,58
        expect(totals.tax_total).toBeCloseTo(6.58, 2)
      })
    })
  },
})
