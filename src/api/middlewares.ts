import { defineMiddlewares } from "@medusajs/framework/http"
import { adminSessieGrens } from "../lib/admin-sessie"
import { authRateLimit } from "../lib/rate-limit/middleware"

export default defineMiddlewares({
  routes: [
    // Rate-limit op inloggen, registreren en wachtwoord-reset (klant en admin).
    // Uitzetten in noodgeval: AUTH_RATE_LIMIT=false.
    // Bewust alle methodes en heel /auth: Medusa logt ook in via GET en HEAD, en het pad
    // kan met hoofdletters of %-codes geschreven worden. De limiter kiest zelf de routes.
    { matcher: "/auth*", middlewares: [authRateLimit] },
    // Een adminsessie stopt altijd 10 uur na het inloggen, ook als hij gebruikt blijft worden.
    { matcher: "/admin*", middlewares: [adminSessieGrens] },
    // Ruwe body bewaren voor de HMAC-controle van de ChannelDock-webhook.
    { matcher: "/hooks/channeldock", method: ["POST"], bodyParser: { preserveRawBody: true } },
  ],
})
