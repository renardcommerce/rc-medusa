import { writeFileSync } from "node:fs"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createCollectionsWorkflow,
  createInventoryLevelsWorkflow,
  createOrderFulfillmentWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createPromotionsWorkflow,
  createRegionsWorkflow,
  createReturnReasonsWorkflow,
  createSalesChannelsWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  markOrderFulfillmentAsDeliveredWorkflow,
  updatePricePreferencesWorkflow,
} from "@medusajs/medusa/core-flows"
import { STAFFELS, staffelPromotionInput } from "../../src/lib/staffelkorting"

jest.setTimeout(180 * 1000)

// Afspraak met de shop (rc-storefront): deze test loopt de hele bestelroute door met precies de
// velden die de storefront vraagt. Medusa laat sinds 2.21 niet-toegestane velden stil weg; dan
// zou de shop zonder foutmelding prijzen, voorraad of bezorgdata missen. Hier valt dat op.
// CONTRACT_OUT=<bestand> schrijft alle gevonden veldpaden weg, om twee versies te vergelijken.
const PRODUCT_FIELDS =
  "*variants.calculated_price,+variants.inventory_quantity,*variants.images,*images,+metadata,+tags,*categories,"
const FEED_FIELDS =
  "id,title,handle,description,thumbnail,*images,*categories,*variants,*variants.calculated_price,+variants.inventory_quantity,+variants.manage_inventory,+variants.allow_backorder"
const CART_FIELDS =
  "*items, *region, *items.product, *items.variant, *items.thumbnail, *items.metadata, +items.total, *promotions, +shipping_methods.name, +completed_at"

/** Alle paden met een echte waarde (null telt niet mee), lijsten als []. */
function paden(x: any, pad = "", uit = new Set<string>()): Set<string> {
  if (Array.isArray(x)) x.forEach((v) => paden(v, `${pad}[]`, uit))
  else if (x && typeof x === "object") Object.entries(x).forEach(([k, v]) => paden(v, pad ? `${pad}.${k}` : k, uit))
  else if (x !== null && x !== undefined) uit.add(pad)
  return uit
}

medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ api, getContainer }) => {
    describe("Afspraak met de storefront", () => {
      it("de hele bestelroute geeft de velden die de shop gebruikt", async () => {
        const container = getContainer()
        const link = container.resolve(ContainerRegistrationKeys.LINK)
        const run = async (wf: any, input: any) => (await wf(container).run({ input })).result

        const [sc] = await run(createSalesChannelsWorkflow, { salesChannelsData: [{ name: "Webshop" }] })
        const [key] = await run(createApiKeysWorkflow, {
          api_keys: [{ title: "Storefront", type: "publishable", created_by: "test" }],
        })
        await run(linkSalesChannelsToApiKeyWorkflow, { id: key.id, add: [sc.id] })
        const [region] = await run(createRegionsWorkflow, {
          regions: [
            {
              name: "Netherlands", currency_code: "eur", countries: ["nl", "be"], automatic_taxes: true,
              is_tax_inclusive: true, payment_providers: ["pp_system_default"],
            },
          ],
        })
        // Prijzen in euro zijn incl. btw, net als in productie.
        await run(updatePricePreferencesWorkflow, {
          selector: { attribute: "currency_code", value: "eur" }, update: { is_tax_inclusive: true },
        })
        await run(createTaxRegionsWorkflow, [
          { country_code: "nl", provider_id: "tp_system", default_tax_rate: { name: "NL21", code: "NL21", rate: 21 } },
          { country_code: "be", provider_id: "tp_system", default_tax_rate: { name: "BE21", code: "BE21", rate: 21 } },
        ])
        const [loc] = await run(createStockLocationsWorkflow, { locations: [{ name: "Magazijn" }] })
        await run(linkSalesChannelsToStockLocationWorkflow, { id: loc.id, add: [sc.id] })
        await link.create({
          [Modules.STOCK_LOCATION]: { stock_location_id: loc.id },
          [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
        })
        const [profile] = await run(createShippingProfilesWorkflow, { data: [{ name: "Standaard", type: "default" }] })
        const set = await container.resolve(Modules.FULFILLMENT).createFulfillmentSets({
          name: "NL en BE", type: "shipping",
          service_zones: [
            { name: "NL en BE", geo_zones: [{ country_code: "nl", type: "country" }, { country_code: "be", type: "country" }] },
          ],
        })
        await link.create({
          [Modules.STOCK_LOCATION]: { stock_location_id: loc.id },
          [Modules.FULFILLMENT]: { fulfillment_set_id: set.id },
        })
        await run(createShippingOptionsWorkflow, [
          {
            name: "Standaard verzending (NL & BE)", price_type: "flat", provider_id: "manual_manual",
            service_zone_id: set.service_zones[0].id, shipping_profile_id: profile.id,
            type: { label: "Standaard", description: "Post", code: "standaard" },
            prices: [
              { currency_code: "eur", amount: 6.95 },
              { currency_code: "eur", amount: 0, rules: [{ attribute: "item_total", operator: "gte", value: 20 }] },
            ],
            rules: [
              { attribute: "enabled_in_store", value: "true", operator: "eq" },
              { attribute: "is_return", value: "false", operator: "eq" },
            ],
          },
        ])
        const [parent] = await run(createProductCategoriesWorkflow, {
          product_categories: [{ name: "Audio & Video", handle: "audio-video", is_active: true }],
        })
        const [child] = await run(createProductCategoriesWorkflow, {
          product_categories: [{ name: "HDMI", handle: "hdmi", is_active: true, parent_category_id: parent.id }],
        })
        const [col] = await run(createCollectionsWorkflow, { collections: [{ title: "Uitgelicht", handle: "uitgelicht" }] })
        const [product] = await run(createProductsWorkflow, {
          products: [
            {
              title: "HDMI kabel", handle: "hdmi-kabel", description: "Een kabel", status: "published",
              thumbnail: "https://cdn.example.test/1.jpg", images: [{ url: "https://cdn.example.test/1.jpg" }],
              metadata: { ean: "123" }, category_ids: [parent.id, child.id], collection_id: col.id,
              shipping_profile_id: profile.id, sales_channels: [{ id: sc.id }],
              options: [{ title: "Standaard", values: ["Standaard"] }],
              variants: [
                {
                  title: "Standaard", sku: "TEST-1", ean: "8720648987823", manage_inventory: true,
                  options: { Standaard: "Standaard" }, prices: [{ currency_code: "eur", amount: 18.95 }],
                },
              ],
            },
          ],
        })
        const { data: items } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "inventory_item", fields: ["id"] })
        await run(createInventoryLevelsWorkflow, {
          inventory_levels: [{ inventory_item_id: items[0].id, location_id: loc.id, stocked_quantity: 50 }],
        })
        await run(createPromotionsWorkflow, { promotionsData: STAFFELS.map((s) => staffelPromotionInput(s)) })
        await run(createReturnReasonsWorkflow, { data: [{ value: "defect", label: "Defect" }] })

        const uit: Record<string, string[]> = {}
        const pk = { "x-publishable-api-key": key.token }
        let auth: Record<string, string> = {}
        const call = async (naam: string, method: "get" | "post", url: string, body?: any) => {
          const cfg = { headers: { ...pk, ...auth } }
          try {
            const { data } = method === "get" ? await api.get(url, cfg) : await api.post(url, body ?? {}, cfg)
            uit[naam] = [...paden(data)].sort()
            return data
          } catch (e: any) {
            throw new Error(`${naam}: ${e?.response?.status} ${JSON.stringify(e?.response?.data)}`)
          }
        }
        const q = (o: Record<string, any>) => new URLSearchParams(o).toString()
        const moet = (naam: string, velden: string[]) => {
          const mist = velden.filter((v) => !uit[naam].includes(v))
          expect({ naam, mist }).toEqual({ naam, mist: [] })
        }

        // Catalogus
        const r = q({ region_id: region.id })
        const prijs = ["calculated_price.calculated_amount", "calculated_price.original_amount", "calculated_price.currency_code"]
        await call("regions", "get", "/store/regions")
        moet("regions", ["regions[].id", "regions[].currency_code", "regions[].countries[].iso_2"])
        await call("products", "get", `/store/products?${r}&${q({ fields: PRODUCT_FIELDS, handle: "hdmi-kabel" })}`)
        moet("products", [
          "products[].title", "products[].handle", "products[].description", "products[].thumbnail", "products[].images[].url",
          "products[].metadata.ean", "products[].categories[].handle", "products[].variants[].id", "products[].variants[].ean",
          "products[].variants[].manage_inventory", "products[].variants[].allow_backorder",
          "products[].variants[].inventory_quantity", ...prijs.map((p) => `products[].variants[].${p}`),
        ])
        await call("feed", "get", `/store/products?${r}&${q({ fields: FEED_FIELDS })}`)
        moet("feed", [
          "products[].id", "products[].variants[].ean", "products[].variants[].inventory_quantity", "products[].categories[].name",
          "products[].images[].url", ...prijs.map((p) => `products[].variants[].${p}`),
        ])
        await call("home", "get", `/store/products?${r}&${q({ "collection_id[]": col.id, fields: "*variants.calculated_price,+variants.inventory_quantity,*images" })}`)
        await call("sitemap", "get", `/store/products?${q({ fields: "handle,updated_at,+variants.manage_inventory,+variants.allow_backorder,+variants.inventory_quantity" })}`)
        moet("sitemap", ["products[].handle", "products[].updated_at", "products[].variants[].inventory_quantity"])
        await call("bestelbaar", "get", `/store/products?${q({ fields: "id,*categories,+variants.manage_inventory,+variants.allow_backorder,+variants.inventory_quantity" })}`)
        moet("bestelbaar", ["products[].categories[].id", "products[].variants[].inventory_quantity", "products[].variants[].manage_inventory"])
        await call("variant", "get", `/store/product-variants/${product.variants[0].id}?${q({ fields: "*images" })}`)
        await call("categories", "get", `/store/product-categories?${q({ fields: "*category_children, *parent_category" })}`)
        moet("categories", [
          "product_categories[].handle", "product_categories[].category_children[].handle", "product_categories[].parent_category.handle",
        ])
        await call("category", "get", `/store/product-categories?${q({ handle: "hdmi", fields: "*category_children, *parent_category, *parent_category.parent_category" })}`)
        await call("collections", "get", "/store/collections?limit=100")
        await call("collection", "get", `/store/collections?${q({ handle: "uitgelicht", fields: "*products" })}`)

        // Klant, winkelwagen en afrekenen
        const login = { email: "klant@example.test", password: "Test-wachtwoord-123!" }
        const reg = await api.post("/auth/customer/emailpass/register", login)
        auth = { authorization: `Bearer ${reg.data.token}` }
        await call("customer-create", "post", "/store/customers", { email: login.email, first_name: "Test", last_name: "Klant" })
        const token = (await api.post("/auth/customer/emailpass", login)).data.token
        auth = { authorization: `Bearer ${token}` }
        await call("address", "post", "/store/customers/me/addresses", {
          first_name: "Test", last_name: "Klant", address_1: "Teststraat 1", postal_code: "1234 AB", city: "Utrecht", country_code: "nl",
        })
        auth = {}
        const { cart } = await call("cart-create", "post", "/store/carts", {
          region_id: region.id, shipping_address: { country_code: "nl" },
        })
        const c = `/store/carts/${cart.id}`
        await call("line-item", "post", `${c}/line-items`, { variant_id: product.variants[0].id, quantity: 2 })
        auth = { authorization: `Bearer ${token}` }
        await call("transfer", "post", `${c}/customer`)
        const adres = {
          first_name: "Test", last_name: "Klant", address_1: "Teststraat 1", postal_code: "1234 AB", city: "Utrecht",
          country_code: "nl", company: "Testbedrijf", phone: "0612345678",
        }
        await call("cart-address", "post", c, { email: login.email, shipping_address: adres, billing_address: adres })
        const opties = await call("shipping-options", "get", `/store/shipping-options?${q({ cart_id: cart.id })}`)
        moet("shipping-options", ["shipping_options[].id", "shipping_options[].name", "shipping_options[].amount", "shipping_options[].price_type"])
        await call("shipping-method", "post", `${c}/shipping-methods`, { option_id: opties.shipping_options[0].id })
        const { cart: vol } = await call("cart", "get", `${c}?${q({ fields: CART_FIELDS })}`)
        moet("cart", [
          "cart.id", "cart.email", "cart.region.id", "cart.total", "cart.item_total", "cart.tax_total", "cart.discount_total", "cart.shipping_total",
          "cart.items[].id", "cart.items[].quantity", "cart.items[].total", "cart.items[].unit_price", "cart.items[].thumbnail",
          "cart.items[].product_handle", "cart.items[].product.id", "cart.items[].variant.id", "cart.shipping_methods[].name",
          "cart.shipping_address.address_1", "cart.shipping_address.company", "cart.billing_address.postal_code", "cart.promotions[].code",
        ])
        // 2 × 18,95 met 4% staffelkorting, gratis verzending vanaf 20
        expect(vol.total).toBeCloseTo(36.38, 2)
        expect(vol.shipping_total).toBe(0)
        await call("payment-providers", "get", `/store/payment-providers?${r}`)
        moet("payment-providers", ["payment_providers[].id"])
        const { payment_collection } = await call("payment-collection", "post", "/store/payment-collections", { cart_id: cart.id })
        await call("payment-session", "post", `/store/payment-collections/${payment_collection.id}/payment-sessions`, {
          provider_id: "pp_system_default",
        })
        await call("cart-payment", "get", `${c}?${q({ fields: CART_FIELDS })}`)
        moet("cart-payment", ["cart.payment_collection.payment_sessions[].provider_id", "cart.payment_collection.payment_sessions[].status"])
        const { order } = await call("complete", "post", `${c}/complete`)
        moet("complete", ["order.id", "order.shipping_address.country_code"])

        // Account: bestelling, bezorgd, retour
        const o = `/store/orders/${order.id}`
        const ORDER_FIELDS = "*payment_collections.payments,*items,*items.metadata,*items.variant,*items.product"
        await call("order", "get", `${o}?${q({ fields: ORDER_FIELDS })}`)
        moet("order", [
          "order.display_id", "order.created_at", "order.email", "order.total", "order.item_total", "order.shipping_total", "order.tax_total",
          "order.items[].title", "order.items[].quantity", "order.items[].total", "order.items[].thumbnail", "order.items[].product_handle",
          "order.shipping_address.address_1", "order.shipping_methods[].name",
          "order.payment_collections[].payments[].provider_id", "order.payment_collections[].payments[].amount",
        ])
        await call("orders", "get", `/store/orders?${q({ limit: 10, offset: 0, order: "-created_at", fields: "*items,+items.metadata,*items.variant,*items.product" })}`)
        moet("orders", ["orders[].display_id", "orders[].total", "orders[].items[].quantity", "orders[].items[].thumbnail"])
        await call("customer", "get", `/store/customers/me?${q({ fields: "*orders" })}`)
        moet("customer", ["customer.email", "customer.first_name", "customer.addresses[].address_1"])

        const f = await run(createOrderFulfillmentWorkflow, {
          order_id: order.id, items: [{ id: order.items[0].id, quantity: 2 }],
        })
        await run(markOrderFulfillmentAsDeliveredWorkflow, { orderId: order.id, fulfillmentId: f.id })
        await call("return-order", "get", `${o}?${q({ fields: "*items,*items.variant,*items.product,*shipping_address,*fulfillments,+fulfillment_status" })}`)
        moet("return-order", ["order.fulfillment_status", "order.fulfillments[].delivered_at", "order.items[].id"])
        await call("return-reasons", "get", "/store/return-reasons")
        moet("return-reasons", ["return_reasons[].value", "return_reasons[].label"])
        await call("order-returns", "get", `${o}?${q({ fields: "id,*returns" })}`)

        if (process.env.CONTRACT_OUT) writeFileSync(process.env.CONTRACT_OUT, JSON.stringify(uit, null, 1))
      })
    })
  },
})
