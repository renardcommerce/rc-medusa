import { defineMiddlewares } from "@medusajs/framework/http"
import { authRateLimit } from "../lib/rate-limit/middleware"

export default defineMiddlewares({
  routes: [
    // Rate-limit op inloggen, registreren en wachtwoord-reset (klant en admin).
    // Uitzetten in noodgeval: AUTH_RATE_LIMIT=false.
    { matcher: "/auth/customer/emailpass*", method: ["POST"], middlewares: [authRateLimit] },
    { matcher: "/auth/user/emailpass*", method: ["POST"], middlewares: [authRateLimit] },
    // Ruwe body bewaren voor de HMAC-controle van de ChannelDock-webhook.
    { matcher: "/hooks/channeldock", method: ["POST"], bodyParser: { preserveRawBody: true } },
  ],
})
