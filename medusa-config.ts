import { loadEnv, defineConfig } from '@medusajs/framework/utils'
import { rcAdminPwa } from "./rc-admin-pwa"
loadEnv(process.env.NODE_ENV || 'development', process.cwd())

// --- Betaling: Mollie (iDEAL + Bancontact) -------------------------------
// Alleen actief als MOLLIE_API_KEY gezet is (test_… eerst, later live_…).
// Zonder key draait de backend zoals voorheen (alleen pp_system_default).
// Provider-id's in Medusa: pp_mollie_ideal en pp_mollie_bancontact.
const MOLLIE_API_KEY = process.env.MOLLIE_API_KEY
const BACKEND_URL = process.env.MEDUSA_BACKEND_URL || 'https://api.rcchoice.nl'
const STOREFRONT_URL = process.env.STOREFRONT_URL || 'https://shop.rcchoice.nl'

const mollieProvider = (id: string, method: string) => ({
  resolve: './src/modules/mollie',
  id,
  options: {
    apiKey: MOLLIE_API_KEY,
    method,
    providerId: id,
    backendUrl: BACKEND_URL,
    storefrontUrl: STOREFRONT_URL,
    description: process.env.MOLLIE_DESCRIPTION || 'Bestelling RC CHOICE',
  },
})

const paymentModule = MOLLIE_API_KEY
  ? [
      {
        resolve: '@medusajs/medusa/payment',
        options: {
          providers: [
            mollieProvider('ideal', 'ideal'),
            mollieProvider('bancontact', 'bancontact'),
          ],
        },
      },
    ]
  : []

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    databaseDriverOptions: {
      connection: { ssl: false }
    },
    redisUrl: process.env.REDIS_URL,
    http: {
      storeCors: process.env.STORE_CORS || 'http://localhost:8000',
      adminCors: process.env.ADMIN_CORS || 'http://localhost:9000',
      authCors: process.env.AUTH_CORS || 'http://localhost:9000',
      jwtSecret: process.env.JWT_SECRET || "supersecret",
      cookieSecret: process.env.COOKIE_SECRET || "supersecret",
    }
  },
  admin: {
    vite: () => ({ plugins: [rcAdminPwa()] }),
  },
  modules: [...paymentModule],
})
