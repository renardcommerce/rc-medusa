import { loadEnv, defineConfig } from '@medusajs/framework/utils'
import { rcAdminPwa } from "./rc-admin-pwa"
loadEnv(process.env.NODE_ENV || 'development', process.cwd())

// --- Mails: Resend --------------------------------------------------------
// Alleen actief met RESEND_API_KEY. Afzender moet op een in Resend
// geverifieerd domein staan (bv. bestellingen@rcchoice.nl).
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
                from: process.env.RESEND_FROM || 'RC CHOICE <bestellingen@rcchoice.nl>',
                replyTo: process.env.RESEND_REPLY_TO || 'service@renardcommerce.com',
              },
            },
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
  modules: [...notificationModule],
})
