import { loadEnv, defineConfig } from '@medusajs/framework/utils'
import { rcAdminPwa } from "./rc-admin-pwa"
import { requiredSecret } from "./config-secrets"
import { ADMIN_SESSION_MS } from "./src/lib/admin-sessie"
loadEnv(process.env.NODE_ENV || 'development', process.cwd())

// --- Betaling: Mollie --------------------------------------------------------
// iDEAL, Bancontact, creditcard, Apple Pay, Google Pay en PayPal. GEEN Klarna:
// alleen methodes die hier staan kunnen in de shop gekozen worden, ook als ze
// in het Mollie-dashboard aan staan.
// Alleen actief als MOLLIE_API_KEY gezet is (test_… eerst, later live_…).
// Zonder key draait de backend zoals voorheen (alleen pp_system_default).
// Provider-id's in Medusa: pp_mollie_<id>. Een provider is pas zichtbaar
// in de shop als hij in de admin aan een regio is gekoppeld (Settings →
// Regions) én de methode in het Mollie-dashboard actief is.
const MOLLIE_API_KEY = process.env.MOLLIE_API_KEY
const BACKEND_URL = process.env.MEDUSA_BACKEND_URL || 'https://api.rcchoice.nl'
const STOREFRONT_URL = process.env.STOREFRONT_URL || 'https://rcchoice.nl'

const mollieProvider = (id: string, method: string, fallbackMethod?: string) => ({
  resolve: './src/modules/mollie',
  id,
  options: {
    apiKey: MOLLIE_API_KEY,
    method,
    fallbackMethod,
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
            // Kaart en Apple Pay via de Mollie-betaalpagina (3-D Secure en
            // Apple Pay-domein regelt Mollie). Status "paid" = afgeschreven,
            // net als iDEAL: capturePayment hoeft niets extra te doen.
            mollieProvider('creditcard', 'creditcard'),
            mollieProvider('applepay', 'applepay'),
            // Google Pay: Mollie toont het op de kaartpagina als browser en
            // apparaat het kunnen. Eerst "googlepay"; weigert Mollie die
            // methode, dan "creditcard" (kaartpagina met Google Pay-knop).
            mollieProvider('googlepay', 'googlepay', 'creditcard'),
            mollieProvider('paypal', 'paypal'),
          ],
        },
      },
    ]
  : []

// --- Redis: event bus, cache, workflow engine en locking ------------------
// Met REDIS_URL (rc-redis op het Coolify-netwerk) gebruiken deze modules
// Redis, zodat events en workflows een herstart overleven en jobs niet
// dubbel lopen. OPT-IN: alleen met REDIS_URL én MEDUSA_REDIS_MODULES=true.
// Anders blijven de standaard in-memory modules actief (zoals nu): veilige
// fallback, ook als REDIS_URL al in Coolify staat.
const REDIS_URL = process.env.REDIS_URL
const useRedisModules =
  !!REDIS_URL && process.env.MEDUSA_REDIS_MODULES === 'true'

const redisModules = useRedisModules
  ? [
      {
        resolve: '@medusajs/medusa/event-bus-redis',
        options: { redisUrl: REDIS_URL },
      },
      {
        resolve: '@medusajs/medusa/cache-redis',
        options: { redisUrl: REDIS_URL, ttl: 30 },
      },
      {
        resolve: '@medusajs/medusa/workflow-engine-redis',
        options: { redis: { redisUrl: REDIS_URL } },
      },
      {
        resolve: '@medusajs/medusa/locking',
        options: {
          providers: [
            {
              resolve: '@medusajs/medusa/locking-redis',
              id: 'locking-redis',
              is_default: true,
              options: { redisUrl: REDIS_URL },
            },
          ],
        },
      },
    ]
  : []

// --- Mails: Resend --------------------------------------------------------
// Alleen actief met RESEND_API_KEY. Afzender moet op een in Resend
// geverifieerd domein staan (bv. noreply@rcchoice.nl).
const RESEND_API_KEY = process.env.RESEND_API_KEY
const notificationModule = RESEND_API_KEY
  ? [
      {
        resolve: '@medusajs/medusa/notification',
        options: {
          providers: [
            {
              resolve: './src/modules/resend',
              id: 'resend',
              options: {
                channels: ['email'],
                apiKey: RESEND_API_KEY,
                from: process.env.RESEND_FROM || 'RC CHOICE <noreply@rcchoice.nl>',
                replyTo: process.env.RESEND_REPLY_TO || 'service@renardcommerce.com',
              },
            },
          ],
        },
      },
    ]
  : []

// --- ChannelDock (fulfilment via E-Freight) -------------------------------
// UIT tenzij CHANNELDOCK_ENABLED=true. Zonder sleutels doet hij ook met vlag niets.
const channelDockModule =
  process.env.CHANNELDOCK_ENABLED === 'true'
    ? [{ resolve: './src/modules/channeldock' }]
    : []

// --- Inloggen: wachtwoord, plus tweestapsverificatie (MFA) voor de admin ------
// Ingebouwd in Medusa 2.25. Doet niets zolang AUTH_MFA_ENCRYPTION_KEY niet in Coolify
// staat en niemand MFA in zijn profiel aanzet. De sleutel versleutelt de geheimen van de
// authenticator-app: kwijt of gewijzigd = codes werken niet meer (herstelcodes wel).
// Instellen, testen en terugdraaien: docs/ADMIN-MFA.md.
const authModule = {
  resolve: '@medusajs/medusa/auth',
  options: {
    mfa: {
      encryption_key: process.env.AUTH_MFA_ENCRYPTION_KEY,
      // MFA uitzetten vraagt een geldige code, niet alleen een open sessie.
      disable_policy: 'challenge',
      identity_max_failed_attempts: 5,
      providers: [{ id: 'totp', options: { issuer: 'RC Choice admin' } }],
    },
    providers: [{ resolve: '@medusajs/medusa/auth-emailpass', id: 'emailpass' }],
  },
}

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
      jwtSecret: requiredSecret("JWT_SECRET"),
      cookieSecret: requiredSecret("COOKIE_SECRET"),
    },
    // Sessie van de admin (de shop gebruikt geen sessies). Medusa zet zelf al HttpOnly en
    // in productie Secure. Strict: de cookie gaat nooit mee vanaf een andere site.
    sessionOptions: { ttl: ADMIN_SESSION_MS },
    cookieOptions: { sameSite: "strict" },
  },
  admin: {
    vite: () => ({ plugins: [rcAdminPwa()] }),
  },
  modules: [authModule, ...redisModules, ...paymentModule, ...notificationModule, ...channelDockModule],
})
