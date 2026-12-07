import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  createApiKeysWorkflow,
  createProductsWorkflow,
  createPromotionsWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
} from "@medusajs/medusa/core-flows"
import { STAFFELS, staffelPromotionInput } from "../../src/lib/staffelkorting"

jest.setTimeout(120 * 1000)

// Reproduceert de shop-flow: gast-winkelwagen (met verzendland, zoals de
// storefront hem aanmaakt) -> registreren/inloggen -> winkelwagen overzetten
// naar de klant (POST /store/carts/:id/customer).
medusaIntegrationTestRunner({
  inApp: true,
  env: {},
  testSuite: ({ api, getContainer }) => {
    describe("Winkelwagen overzetten na inloggen", () => {
      let pk: string
      let regionId: string
      let variantId: string

      beforeEach(async () => {
        const container = getContainer()

        const {
          result: [sc],
        } = await createSalesChannelsWorkflow(container).run({
          input: { salesChannelsData: [{ name: "Webshop" }] },
        })

        const {
          result: [key],
        } = await createApiKeysWorkflow(container).run({
          input: { api_keys: [{ title: "Storefront", type: "publishable", created_by: "test" }] },
        })
        pk = key.token
        await linkSalesChannelsToApiKeyWorkflow(container).run({
          input: { id: key.id, add: [sc.id] },
        })

        const {
          result: [region],
        } = await createRegionsWorkflow(container).run({
          input: {
            regions: [
              {
                name: "Netherlands",
                currency_code: "eur",
                countries: ["nl", "be"],
                automatic_taxes: true,
                is_tax_inclusive: true,
              },
            ],
          },
        })
        regionId = region.id

        await createTaxRegionsWorkflow(container).run({
          input: [
            { country_code: "nl", provider_id: "tp_system", default_tax_rate: { name: "NL21", code: "NL21", rate: 21 } },
            { country_code: "be", provider_id: "tp_system", default_tax_rate: { name: "BE21", code: "BE21", rate: 21 } },
          ],
        })

        const {
          result: [product],
        } = await createProductsWorkflow(container).run({
          input: {
            products: [
              {
                title: "Micro HDMI kabel",
                status: "published",
                sales_channels: [{ id: sc.id }],
                options: [{ title: "Standaard", values: ["Standaard"] }],
                variants: [
                  {
                    title: "Standaard",
                    sku: "TEST-HDMI-1",
                    manage_inventory: false,
                    options: { Standaard: "Standaard" },
                    prices: [{ currency_code: "eur", amount: 14.95 }],
                  },
                ],
              },
            ],
          },
        })
        variantId = product.variants[0].id

        // Zelfde automatische staffelpromoties als in productie.
        await createPromotionsWorkflow(container).run({
          input: { promotionsData: STAFFELS.map((s) => staffelPromotionInput(s)) as any },
        })
      })

      async function guestCart(quantity: number) {
        const headers = { "x-publishable-api-key": pk }
        const {
          data: { cart },
        } = await api.post(
          "/store/carts",
          { region_id: regionId, shipping_address: { country_code: "nl" } },
          { headers }
        )
        await api.post(
          `/store/carts/${cart.id}/line-items`,
          { variant_id: variantId, quantity },
          { headers }
        )
        return cart.id as string
      }

      async function registerAndLogin(email: string) {
        const password = "Test-wachtwoord-123!"
        const reg = await api.post("/auth/customer/emailpass/register", { email, password })
        await api.post(
          "/store/customers",
          { email },
          { headers: { authorization: `Bearer ${reg.data.token}`, "x-publishable-api-key": pk } }
        )
        const login = await api.post("/auth/customer/emailpass", { email, password })
        return login.data.token as string
      }

      async function transfer(cartId: string, token: string) {
        try {
          return await api.post(
            `/store/carts/${cartId}/customer`,
            {},
            { headers: { authorization: `Bearer ${token}`, "x-publishable-api-key": pk } }
          )
        } catch (e: any) {
          // Laat de echte backendfout zien in de CI-log.
          throw new Error(
            `transfer faalde: ${e?.response?.status} ${JSON.stringify(e?.response?.data)}`
          )
        }
      }

      it.each([1, 2])("zet een gast-winkelwagen met %i stuk(s) over naar de klant", async (qty) => {
        const cartId = await guestCart(qty)
        const token = await registerAndLogin(`klant-${qty}@example.test`)

        const res = await transfer(cartId, token)

        expect(res.status).toBe(200)
        expect(res.data.cart.customer_id).toBeTruthy()
        expect(res.data.cart.email).toBe(`klant-${qty}@example.test`)
        expect(res.data.cart.items).toHaveLength(1)
        expect(res.data.cart.items[0].quantity).toBe(qty)
      })

      it("tweede keer overzetten (zelfde klant) is geen fout", async () => {
        const cartId = await guestCart(1)
        const token = await registerAndLogin("klant-opnieuw@example.test")
        await transfer(cartId, token)
        const res = await transfer(cartId, token)
        expect(res.status).toBe(200)
      })
    })
  },
})
