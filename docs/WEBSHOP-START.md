# WEBSHOP-START — inventaris fase 1 (read-only)

Stand: 1 december 2026 · bron: overdracht "Medusa-overdracht RC Choice" + code in `rc-medusa` en `rc-storefront` (default branch, commits `632c70d` en `3a65017`).
Alleen gelezen en gedocumenteerd: geen code, data, instellingen of externe systemen gewijzigd. Geen secrets in dit document.

Legenda: ✅ gecontroleerd in code · ⚠️ aanname / niet te controleren vanuit deze omgeving · ❌ ontbreekt

---

## 0. Belangrijkste conclusie

1. **De echte catalogus en configuratie staan alleen in de productie-database**, niet in de repo. `src/scripts/seed.ts` is nog de standaard Medusa-demo (T-shirts, regio "Europe" zonder NL/BE, "European Warehouse" Kopenhagen). Regions, producten, variant-ID's, voorraadlocaties en shipping options zijn daarom **niet** vanuit de code vast te stellen. ⚠️
2. **Er bestaat nog geen enkele ChannelDock- of E-Freight-koppeling** in beide repos. ❌
3. **`medusa-config.ts` registreert geen modules**: geen Stripe/betaalprovider, geen file-storage, geen notificatie (mail), geen Redis event bus / workflow engine. De storefront verwacht wel Stripe (iDEAL/Bancontact). Of productie dit via andere config heeft, is niet te zien. ⚠️/❌
4. Vanuit deze cloudomgeving zijn `shop.rcchoice.nl`, `api.rcchoice.nl` en `channeldock.com` **geblokkeerd** (proxy 403). Niets aan gewijzigd.

---

## 1. Medusa-backend (`rc-medusa`)

| Onderdeel | Bevinding | Status |
|---|---|---|
| Versie | `@medusajs/medusa`, `framework`, `cli`, `admin-sdk` **2.14.1** (Medusa v2) | ✅ |
| Basis | Fork van `medusa-starter-default` (upstream gemarkeerd als *deprecated*, opvolger `dtc-starter`) | ✅ |
| Eigen aanpassingen | Alleen `rc-admin-pwa.ts` (admin-favicon/PWA), Dockerfile, `medusa-config.ts` (CORS/DB) | ✅ |
| Modules in config | Geen. Alleen Medusa-defaults (o.a. product, inventory, stock-location, fulfillment met `manual_manual`, payment met `pp_system_default`, tax `tp_system`) | ✅ |
| Plugins | Geen | ✅ |
| Custom API | `src/api/store/custom` en `src/api/admin/custom` — lege voorbeeldroutes (200 OK) | ✅ |
| Subscribers / jobs / workflows / links / modules | Alleen README's, geen code | ✅ |
| Betaling | Geen betaalprovider geconfigureerd in `medusa-config.ts` (geen Stripe-module) | ❌ / ⚠️ productie |
| Redis | `REDIS_URL` gezet, maar geen `event-bus-redis`/`workflow-engine-redis`/`cache-redis`-module → events lopen in-memory (verloren bij herstart) | ⚠️ risico voor koppeling |
| File storage | Geen file-module (S3/MinIO). Storefront laadt beelden van `cdn.rcchoice.nl` | ⚠️ |
| Mail/notificaties | Geen notificatie-module → geen orderbevestigingsmail vanuit Medusa | ❌ / ⚠️ |
| Secrets-fallback | `jwtSecret`/`cookieSecret` vallen terug op `"supersecret"` als env-var ontbreekt | ⚠️ controleren in productie |
| DB | `ssl: false` in `databaseDriverOptions` | ⚠️ ok als DB intern (Coolify-netwerk) |
| Deploy | Dockerfile: `medusa build && db:migrate && medusa start` (geen seed) — vermoedelijk via Coolify | ✅ code / ⚠️ hosting |
| Tests | Alleen `integration-tests/http/health.spec.ts` | ✅ |

### Regions NL/BE, verkoopkanalen, voorraadlocaties, shipping, staffelkorting

| Onderdeel | In code (seed) | Wat de storefront verwacht | Status |
|---|---|---|---|
| Region | "Europe" met gb/de/dk/se/fr/es/it — **geen NL/BE** | Checkout-landen alleen `nl` en `be` (`src/lib/util/shipping.ts`) | ⚠️ productie-DB nodig |
| Verkoopkanaal | "Default Sales Channel" + publishable key "Webshop" | `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` | ⚠️ |
| Voorraadlocatie | "European Warehouse" (Kopenhagen) | — | ⚠️ voor E-Freight een eigen locatie nodig |
| Shipping options | Demo "Standard/Express" € 10 | "Standaard verzending (NL & BE)": € 6,95, gratis vanaf € 20 (incl. btw, na korting) | ⚠️ prijsregel in admin controleren |
| Retour-optie | — | `RETURN_SHIPPING_OPTION_ID` (env, server) | ⚠️ |
| Staffelkorting | Niets in backend | Alleen weergave, vlag `NEXT_PUBLIC_SHOW_TIER_DISCOUNT=false`: 2 st −4 %, 4 st −8 %, 8 st −12 % (`src/lib/util/tier-discount.ts`) | ❌ promotie in Medusa nog niet aanwezig (aanname) |

## 2. Storefront (`rc-storefront`) — relevant voor livegang

- Next.js 15.3.9, Medusa JS SDK (`latest`), NL-vertaald, RC CHOICE-design, CI (typecheck, specs, build). ✅
- Betaalproviders in UI: `pp_stripe_stripe`, `pp_stripe-ideal_stripe`, `pp_stripe-bancontact_stripe`, `pp_medusa-payments_default` (`src/lib/constants.tsx`). Backend-tegenhanger ontbreekt in de repo. ⚠️
- EAN wordt getoond vanuit `variant.barcode` (productpagina + JSON-LD `gtin13`). → **EAN moet in Medusa in het veld `barcode` (of `ean`) van de variant staan.** ✅
- Juridische pagina's (`src/lib/content/pages.ts`): FAQ, contact, verzending, retour & herroeping (incl. modelformulier), AV, privacy — **status CONCEPT** (`SHOW_CONCEPT_LABEL = true`). `RETURN_ADDRESS` = `[RETOURADRES nog te bevestigen]`. ⚠️
- Levertijd overal "2 tot 4 werkdagen" (`LEVERTIJD`). Moet passen bij E-Freight-verwerkingstijd. ⚠️
- Live catalogus (uit `product-specs.cases.ts`, 05-10-2026): **één product per lengte**, handles = bol-titels (bijv. `usb-3-0-verlengkabel-5gbps-usb-male-naar-usb-male-2-meter`). Varianten-opzet "CAT8 plat 1/2/3 m onder één product" wijkt daar van af → keuze nodig.
- Indexering: `NEXT_PUBLIC_SITE_INDEXABLE` / `NEXT_PUBLIC_SEO_ENABLED` staan standaard uit (noindex).

## 3. EAN-mapping startassortiment (7 EAN's)

Gezocht in beide repos op alle 7 EAN's, titels en handles. **Geen enkele EAN staat in de code**; product-/variant-ID's zitten alleen in de productie-DB (niet bereikbaar). EAN 8720648987915 bewust niet meegenomen.

| # | EAN | Artikel (overdracht) | Prijs | Vrij E-Freight* | Medusa product/variant-ID | Status |
|---|---|---|---:|---:|---|---|
| 1 | 8720648987786 | Mini DisplayPort → HDMI-adapter 4K 30 Hz | € 21,45 | 650 | onbekend | ⚠️ ontbreekt in repo. Let op: live staat een *Mini DP → HDMI 4K **60 Hz** 1,8 m*; niet verwarren |
| 2 | 8720648987946 | DisplayPort → HDMI-adapter compact 4K 60 Hz | € 12,95 | 300 | onbekend | ⚠️ ontbreekt in repo |
| 3 | 8720648987823 | DisplayPort → HDMI-kabel 4K 60 Hz, 1,8 m | € 15,95 | 300 | onbekend | ⚠️ ontbreekt in repo |
| 4 | 8721042980212 | CAT6 plat zwart 2 m | € 10,95 | 250 | onbekend | ⚠️ ontbreekt in repo |
| 5 | 8721042980458 | CAT8 plat zwart 1 m | € 17,95 | 225 | onbekend | ⚠️ ontbreekt in repo |
| 6 | 8721042980472 | CAT8 plat zwart 2 m | € 21,95 | 250 | onbekend | ⚠️ ontbreekt in repo |
| 7 | 8721042980489 | CAT8 plat zwart 3 m | € 23,95 | 225 | onbekend | ⚠️ ontbreekt in repo |

\* Uit overdracht (export `products-channeldock-29625.csv`, na zending ELVB20261201). Momentopname — bij livegang actuele vrije E-Freight-voorraad gebruiken.

**Benodigde vulling per variant (fase 2):** `sku` (voorstel: EAN of ChannelDock-SKU — moet 1-op-1 matchen met ChannelDock), `barcode` = EAN, prijs EUR incl. btw, gewicht, `manage_inventory = true`, inventory level op locatie "E-Freight", sales channel "Default/Webshop".

Ophalen van de echte ID's (zodra toegang er is, alleen lezen):
`GET /admin/product-variants?q=<EAN>&fields=id,sku,barcode,ean,product_id` — of in Admin zoeken op EAN.

## 4. Integratie Medusa → ChannelDock → E-Freight

### Wat ChannelDock biedt (bron: publieke docs/help, via zoekmachine; docs-site zelf geblokkeerd)

- **REST API (v2)**: orders, producten, voorraad, zendingen, retouren. Auth via headers `api_key` + `api_secret`, sleutels aan te maken onder *Settings → API & Webhooks* (aanbevolen: aparte key per integratie). Rate-limit-headers `X-RateLimit-Remaining/Reset`.
- **Webhooks**: in te stellen onder *Settings → API & Webhooks*; met secret → header `X-Channeldock-Signature`. Payload = zelfde structuur als API-endpoint.
- **Native webshopkoppelingen**: Shopify, WooCommerce, CCV, Mijnwebwinkel e.a. **Geen native Medusa-koppeling gevonden.** ⚠️
- Shopify-orderwebhook dedupliceert ("orders die ChannelDock al heeft worden overgeslagen") — of dat ook voor API-orders geldt is ⚠️ onbekend.

### E-Freight
- Aanname ⚠️: E-Freight is in ChannelDock als fulfilmentpartner/magazijn gekoppeld (onderbouwing: zending ELVB20261201 liep via ChannelDock #125157). Medusa praat dus **alleen met ChannelDock**, niet direct met E-Freight. Bevestigen bij Renard/ChannelDock.

### Voorgestelde keten (te bouwen in fase 2, custom code)

| Stap | Richting | Mechanisme (voorstel) | Idempotentie |
|---|---|---|---|
| 1. Order naar ChannelDock | Medusa → CD | Subscriber op `order.placed` → workflow → `POST` order naar CD-API (alleen na betaalde capture) | Medusa-order-ID als externe referentie; vóór aanmaken checken of die al in CD staat; CD-order-ID opslaan in `order.metadata.channeldock_order_id` |
| 2. Fulfilment | CD → E-Freight | Binnen ChannelDock (bestaande koppeling) | n.v.t. |
| 3. Tracking terug | CD → Medusa | CD-webhook (zending/status) → custom route `POST /hooks/channeldock` met signature-check → `createOrderFulfillment` + `createShipment` met trackingcode | Event-ID / CD-zending-ID opslaan; herlevering = no-op |
| 4. Voorraad terug | CD → Medusa | Scheduled job (bv. elke 15 min) of voorraad-webhook → inventory level op locatie "E-Freight" per SKU | Absolute stand zetten (niet optellen) → herhaling veilig |
| 5. Annulering | Medusa → CD | Subscriber `order.canceled` → CD-order annuleren, alleen als nog niet verzonden | Status check vooraf |

Vereisten in Medusa: Redis event bus + workflow engine (events niet in-memory), eigen voorraadlocatie "E-Freight" gekoppeld aan webshop-kanaal en shipping options, fulfilment-provider (`manual` is genoeg als tracking via workflow wordt gezet).

### Testplan (fase 2/3, pas na akkoord echte verzending)
1. Testorder → komt **één keer** in ChannelDock, juiste SKU/EAN en aantal.
2. Zelfde `order.placed`-event opnieuw afspelen → geen tweede CD-order.
3. Verwerking in E-Freight zichtbaar → tracking terug in Medusa + klantmail.
4. Zelfde tracking-webhook twee keer → één fulfilment.
5. Annulering vóór verzending → CD-order geannuleerd, voorraad vrij.
6. Voorraadcorrectie in CD → stand in Medusa gelijk.

## 5. Wat ontbreekt voor livegang

**Toegang/keys (alleen namen; nooit in repo/chat):**
- `CHANNELDOCK_API_KEY`, `CHANNELDOCK_API_SECRET` (aparte key "Medusa webshop")
- `CHANNELDOCK_WEBHOOK_SECRET`
- `CHANNELDOCK_API_URL` (basis-URL v2, te bevestigen)
- Stripe: `STRIPE_API_KEY`, `STRIPE_WEBHOOK_SECRET` (backend), `NEXT_PUBLIC_STRIPE_KEY` (storefront) — of keuze voor andere PSP (Mollie?)
- Medusa Admin-API-token (read-only) om catalogus/ID's te inventariseren
- Mail-provider key (bv. `RESEND_API_KEY`) voor orderbevestiging/track-&-trace
- Bevestigen in productie: `JWT_SECRET`, `COOKIE_SECRET` gezet (niet `supersecret`)

**Betalingen:** Stripe-module (+ iDEAL/Bancontact) in `medusa-config.ts` ontbreekt; account/KYC-status onbekend.

**Juridisch:** AV, privacy, herroeping staan op CONCEPT; retouradres ontbreekt; levertijd afstemmen op E-Freight.

**Verzendregels:** shipping option NL/BE € 6,95 / gratis ≥ € 20 in productie controleren; retour-shipping-option-ID; levertijd/cut-off E-Freight; vervoerder (PostNL/DHL via E-Freight?) onbekend.

**Prijzen/catalogus:** 7 EAN's in Medusa aanmaken of koppelen (ID's onbekend), prijzen uit overdracht verifiëren (incl. btw), keuze product-per-lengte vs. varianten CAT8, beelden/teksten; staffelkorting als promotie in Medusa vóór vlag aan.

**Marge:** inkoopprijs, fulfilmentkosten E-Freight, verzending, betaalfees, retourkosten ontbreken → winstgevendheid per order nog niet te bepalen (zeker bij gratis verzending vanaf € 20).

## 6. Geblokkeerde hosts (cloudomgeving, niets gewijzigd)

| Host | Nodig voor |
|---|---|
| `shop.rcchoice.nl` | live storefront bekijken |
| `api.rcchoice.nl` (⚠️ aangenomen backend-host) | Admin/Store API: regions, producten, variant-ID's, voorraad |
| `cdn.rcchoice.nl` | productbeelden |
| `channeldock.com`, `docs.channeldock.com` | API-docs en API-calls |

## 7. Open vragen voor Renard
1. Wat is de exacte backend-URL en mag ik read-only Admin-toegang (token) krijgen om de echte catalogus/ID's te inventariseren?
2. Bestaan de 7 start-producten al in de live Medusa (zoals de USB-/HDMI-producten), of moeten ze nieuw?
3. CAT8 plat 1/2/3 m: één product met varianten, of per lengte (zoals de rest van de shop)?
4. Betaling: Stripe (zoals storefront verwacht) of iets anders? Is er al een account?
5. Is E-Freight in ChannelDock als fulfilment gekoppeld, en kan ChannelDock een "eigen webshop/API"-kanaal toevoegen (extra kosten per kanaal)?
