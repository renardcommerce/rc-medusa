import { defineMiddlewares } from "@medusajs/framework/http"

export default defineMiddlewares({
  routes: [
    // Ruwe body bewaren voor de HMAC-controle van de ChannelDock-webhook.
    { matcher: "/hooks/channeldock", method: ["POST"], bodyParser: { preserveRawBody: true } },
  ],
})
