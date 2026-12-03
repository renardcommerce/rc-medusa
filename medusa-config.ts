import { loadEnv, defineConfig } from '@medusajs/framework/utils'
import { rcAdminPwa } from "./rc-admin-pwa"
loadEnv(process.env.NODE_ENV || 'development', process.cwd())

// --- Redis: event bus, cache, workflow engine en locking ------------------
// Met REDIS_URL (rc-redis op het Coolify-netwerk) gebruiken deze modules
// Redis, zodat events en workflows een herstart overleven en jobs niet
// dubbel lopen. Zonder REDIS_URL, of met MEDUSA_REDIS_MODULES=false, blijven
// de standaard in-memory modules actief (zoals nu): veilige fallback.
const REDIS_URL = process.env.REDIS_URL
const useRedisModules =
  !!REDIS_URL && process.env.MEDUSA_REDIS_MODULES !== 'false'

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
  modules: [...redisModules],
})
