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

> **Bijgewerkt 03-12-2026: alle 7 gevonden in de live catalogus — zie §8.** Onderstaande tabel is de stand van fase 1 (alleen repo).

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

---

# FASE 1b — 100%-audit live (03-12-2026, read-only)

**Methode.** Er is geen browserpaneel in deze cloudsessie en de computer RENARD kan niet gekoppeld worden. Daarom heb ik een persoonlijke cloudomgeving **"RC Webshop"** aangemaakt die alleen `shop.rcchoice.nl`, `api.rcchoice.nl` en `cdn.rcchoice.nl` doorlaat (met akkoord via de goedkeuringsprompt). Daarna heb ik alleen gelezen: publieke pagina's via curl en headless Chromium (desktop 1366 px en mobiel 375 px). Catalogusdata komt uit de door de storefront gerenderde productpagina's (Next RSC-payload). De publishable key staat níet in de client-JS: de storefront haalt alles server-side op. Medusa-admin heb ik niet bekeken (zonder browserpaneel kan Renard niet inloggen), dus alles wat alleen in de admin zichtbaar is, staat hieronder als ⚪.
Bijwerking: de checkouttests hebben 3 anonieme winkelwagens aangemaakt (testadres, `audit-test@example.com`). Er is **niets besteld**.
Bewijs: `docs/audit-2026-12-03/` (screenshots + `catalogus-166.csv` met alle 166 product- en variant-ID's).

Artefact van de testomgeving (geen fout van de shop): Chromium in de cloud kreeg 404 op chunks met `[countryCode]` in het pad, terwijl curl op exact dezelfde URL 200 kreeg. Die chunks heb ik via curl aan de browser geleverd. `js.stripe.com` is in de cloudomgeving geblokkeerd en daarom gestubd. Dat het artefact niet ook bij echte bezoekers optreedt, is ⚪ niet 100 % bewezen. Advies: 1× handmatig openen in een gewone browser.

## 8. EAN-mapping 7 start-EAN's (live, gevonden ✅)

EAN = SKU = barcode bij alle 7 (en bij alle 166). Elk product heeft precies 1 variant ("Standaard", optie "Uitvoering"). CAT8 plat is niet geherstructureerd.

| EAN | product_id | variant_id | handle | prijs live | gewicht | afm. | foto's (map) | manage_inventory |
|---|---|---|---|---:|---:|---|---|---|
| 8720648987786 | prod_01M1EZA66NERWQ6V0N2TQSNBNK | variant_01M1EZA6H13N2CCWEXP8V719DP | mini-displayport-naar-hdmi-adapter-kabel-4k-30hz-mini-dp-male-naar-hdmi-female | € 21,45 | 33 g | – | 8 (eigen) | false |
| 8720648987946 | prod_01M1EZA66P94YZ87J9DX09JM22 | variant_01M1EZA6H4DH45JPGCPTFSNXW1 | displayport-naar-hdmi-adapter-4k-60hz-dp-male-naar-hdmi-female-compact | € 12,95 | 25 g | – | 8 (eigen) | false |
| 8720648987823 | prod_01M1EZA66KMQ6B4ZH2K03B5SKV | variant_01M1EZA6GVKM9KY1A8XCC06VH9 | displayport-naar-hdmi-kabel-4k-60hz-1-8-meter-dp-male-naar-hdmi-male | € 15,95 | 78 g | – | 8 (eigen) | false |
| 8721042980212 | prod_01M1EZA66KSCX6801MW63PW7EM | variant_01M1EZA6GVJ49FTB9B7VA3C1M8 | internetkabel-cat6-ethernet-netwerk-tot-1000mbps-rj45-platte-utp-kabel-zwart-2-meter | **€ 14,95** | 42 g | – | 8 (map 8720648987403) | false |
| 8721042980458 | prod_01M1EZA66KFE1312Y11ASY2QDR | variant_01M1EZA6GVFTTKFHEY9SE354HK | internetkabel-cat8-ethernet-netwerk-tot-40gbps-rj45-platte-utp-kabel-zwart-1-meter | € 17,95 | 28 g | – | 8 (map 8721042980441) | false |
| 8721042980472 | prod_01M1EZA66JRCYJAXD10R43QDV5 | variant_01M1EZA6GRY45JD95FA90S0ATJ | internetkabel-cat8-ethernet-netwerk-tot-40gbps-rj45-platte-utp-kabel-zwart-2-meter | € 21,95 | 78 g | – | 8 (map 8721042980441) | false |
| 8721042980489 | prod_01M1EZA66K3PM8KNMC47M6988S | variant_01M1EZA6GWXNN91283M5T2CRFE | internetkabel-cat8-ethernet-netwerk-tot-40gbps-rj45-platte-utp-kabel-zwart-3-meter | € 23,95 | 128 g | – | 8 (map 8721042980441) | false |

- **30 Hz vs 60 Hz:** 87786 is de **4K 30Hz** *adapterkabel* (titel en EAN op de pagina bevestigd, screenshot `desktop-prod_minidp30.png`). De 60 Hz-variant is een apart product met een andere EAN. ✅
- **Prijsafwijking 🔴:** CAT6 plat 2 m staat live op **€ 14,95**, in de overdracht op **€ 10,95**. De andere 6 prijzen komen overeen met de overdracht.
- **Gewicht:** CAT8 plat 1/2/3 m = 28/78/128 g (steeds +50 g per meter). Of dit het fysieke gewicht incl. verpakking is, is niet gecontroleerd ⚪.
- **Gedeelde foto's:** 4 van de 7 gebruiken de fotomap van een zuster-EAN uit dezelfde productfamilie. Dat is bedoeld (zie §9) en geen fout.
- **Inventory item / stock location / voorraad:** ⚪ niet zichtbaar via de storefront (alleen via de admin). Wel bewezen: `manage_inventory = false` en `allow_backorder = false`. Medusa houdt dus géén voorraad bij voor deze varianten (zie oververkoop-guard).

## 9. Audit tegen livegang-checklist

✅ bewezen · 🔴 open · ⚪ niet controleerbaar vanuit deze sessie

| # | Punt | Status | Bewijs / bevinding |
|---|---|---|---|
| 1 | Catalogus 166 producten | ✅ | 166 handles via `/nl/store?page=1..n`; categorieën Audio & Video 86 + USB 22 + Netwerk 58 = 166 (`desktop-home.png`) |
| 2 | Foto's | ✅ | 163 producten met 8 foto's, 3 met 4 (DisplayPort→HDMI 4K 120Hz nylon 1/2/3 m). 516 unieke URL's op `cdn.rcchoice.nl`, alle **HTTP 200**. 101 producten delen een fotomap met een zuster-EAN uit dezelfde familie, 0 mismatches |
| 3 | Productteksten | ✅ | Alle 166 hebben een beschrijving (1.089–6.927 tekens), subtitel "RC Choice", categorie en collectie |
| 4 | Engelse resttekst (producten + UI) | ✅ | 0 echte hits in 166 beschrijvingen (1 vals-positief: "Plug-and-play") en in de gerenderde UI-teksten van 14 pagina's |
| 5 | EAN = SKU = barcode | ✅ | 166/166 gelijk, 13 cijfers, geen dubbele SKU's |
| 6 | Gewicht | ✅ | 166/166 gevuld (variant + product) |
| 7 | Afmetingen (l/b/h) | 🔴 | 0/166 gevuld. Kan nodig zijn voor vervoerder/E-Freight |
| 8 | Prijzen | ✅/🔴 | Alle 166 in EUR, geen prijslijsten/acties. CAT6 2 m wijkt af van de overdracht (zie §8) |
| 9 | Voorraadbeheer + oververkoop-guard | 🔴 | `manage_inventory=false` bij 166/166 → Medusa reserveert/controleert geen voorraad. Winkelwagen accepteert 10 stuks zonder check (`cart-qty10.png`) |
| 10 | Voorraadlocatie E-Freight in Medusa | ⚪ | Alleen via admin te zien |
| 11 | Staffelkorting in Medusa | 🔴 | Niet actief: 2/4/8/10× CAT8 1 m = € 35,90 / 71,80 / 143,60 / 179,50 = exact aantal × € 17,95. Blok op de productpagina staat (terecht) uit |
| 12 | Checkout NL tot betaalstap | ✅ | Adres → "Standaard verzending (NL & BE)" € 6,95 onder € 20 → totaal € 21,90, btw € 3,80 (21 %) (`checkout-nl-4payment.png`) |
| 13 | Checkout BE tot betaalstap | ✅ | € 21,95 → verzending € 0,00 ("Je krijgt gratis verzending"), btw € 3,81 (`checkout-be-3delivery.png`) |
| 14 | Landen checkout | ✅ | Alleen België en Nederland |
| 15 | Betaalprovider | 🔴 | Enige optie in NL en BE: **"Handmatige betaling (test)"** (`pp_system_default`). Hiermee kan iedereen een order plaatsen zónder te betalen. De storefront laadt wel `js.stripe.com`, dus er is een Stripe-key in de build gezet. Backend: geen Stripe- of Mollie-module in `medusa-config.ts`. Plan = Mollie → nieuwe provider-module in de backend + betaalcomponent/mapping in de storefront (nu alleen Stripe/iDEAL/Bancontact-iconen) |
| 16 | Mails / Resend | 🔴 | Backend: geen notificatie-module. Gekoppeld Resend-account: **0 domeinen, 0 verzonden mails**. AV belooft "bevestiging per e-mail" en de FAQ "bericht zodra je pakket onderweg is": nu niet waargemaakt |
| 17 | Juridische pagina's | 🔴 | Alle 6 (FAQ, contact, verzending, retour, AV, privacybeleid) laden (200), maar met het label "CONCEPT – NOG JURIDISCH TE CONTROLEREN" |
| 18 | Bedrijfsgegevens | ✅ | KvK 80198961, btw NL003405536B18, adres Fochteloo, e-mail, telefoon op contact en AV |
| 19 | Retouradres E-Freight (Vanadiumweg 13, 3812 PX Amersfoort) | 🔴 | Komt nergens voor. De retourpagina zegt "terug naar het adres dat wij je … doorgeven". In de code staat `RETURN_ADDRESS = "[RETOURADRES nog te bevestigen]"` (`desktop-retour.png`) |
| 20 | Levertijd | ⚪ | "2 tot 4 werkdagen" staat consistent op 4 plekken; of dit haalbaar is via E-Freight is onbekend |
| 21 | SEO achter vlag | ✅ | `x-robots-tag: noindex, nofollow`, robots.txt `Disallow: /`, sitemap.xml leeg (0 URL's). Canonicals aanwezig |
| 22 | Redis event bus / workflow engine | 🔴 | Niet geconfigureerd in `medusa-config.ts` (alleen `redisUrl`). Live config ⚪ |
| 23 | Secrets-fallback `supersecret` | ⚪ | Alleen via Coolify-env te zien |
| 24 | CI | ✅/🔴 | Storefront: CI op PR's, laatste 5 runs groen (t/m 17-10). rc-medusa: **0 workflow-runs** ooit (template-workflows op `master`) |
| 25 | Monitoring | 🔴 | Geen Sentry/uptime/logging gevonden in beide repos. `/health` geeft 200 (handmatig getest) |
| 26 | Mobiel 375 px | ✅ | 14 pagina's zonder horizontale overflow. Sticky koopbalk op de productpagina (`m375-prod_cat8_2m.png`, `m375-home.png`, `m375-cart.png`) |
| 27 | Desktop 1366 px | ✅ | 14 pagina's renderen, 0 foutpagina's. 404 netjes in NL |
| 28 | Medusa-admin (/app) | ⚪ | Bereikbaar (200), niet ingelogd |
| 29 | ChannelDock/E-Freight-koppeling | 🔴 | Bestaat niet (zie §4) |
| 30 | Winkelwagen-btw vóór adres | ⚪ | Winkelwagen toont "Waarvan btw € 0,00" zolang er geen adres is (pas na het adres € 3,80). Cosmetisch, maar kan verwarren |

## 10. Werkpakketten (voorstel, volgorde = eerst zonder fulfilment)

| WP | Inhoud | Grootte | Afhankelijk van |
|---|---|---|---|
| **WP1 — Testbetaling dicht** | `pp_system_default` uit de regio NL/BE halen of de shop tot livegang achter een wachtwoord/onderhoudspagina zetten. Hoogste risico: gratis bestellen nu mogelijk | S | akkoord Renard (admin-instelling) |
| **WP2 — Mollie** | Mollie-provider-module in de backend (`medusa-config.ts`) + iDEAL/Bancontact/kaart in de storefront (constants + betaalknop), testmodus eerst | M | Mollie-account + `MOLLIE_API_KEY` (test) |
| **WP3 — Mails** | Resend: domein `rcchoice.nl` verifiëren (DNS-records = akkoord Renard), notificatie-module + templates orderbevestiging en verzendbevestiging | M | DNS-akkoord, `RESEND_API_KEY` |
| **WP4 — Juridisch & content** | Retouradres E-Freight invullen, concepttekst laten controleren, CONCEPT-label uit, levertijd bevestigen | S | Renard / jurist |
| **WP5 — Prijzen & data** | CAT6 2 m prijs beslissen (€ 14,95 vs € 10,95); afmetingen invullen (min. 7 start-EAN's); gewichten incl. verpakking bevestigen | S | Renard |
| **WP6 — Staffelkorting** | Promotie(s) 2/4/8 stuks −4/8/12 % in Medusa, daarna vlag `NEXT_PUBLIC_SHOW_TIER_DISCOUNT=true` | S | akkoord marge |
| **WP7 — Infra** | Redis event bus + workflow engine, secrets controleren, CI rc-medusa (build + health), uptime/foutmonitoring | M | Coolify-toegang (akkoord) |
| **WP8 — Voorraad** | Voorraadlocatie "E-Freight", `manage_inventory=true` voor de 7 start-EAN's, voorraad = vrije E-Freight-voorraad | S | actuele E-Freight-stand |
| **WP9 — ChannelDock-koppeling** | Order → CD, tracking/voorraad terug, idempotent (zie §4), met testplan | L | CD API-key/secret/webhook-secret, bevestiging E-Freight-koppeling in CD |
| **WP10 — Go-live** | Testorder end-to-end, SEO-vlaggen aan, eerst alleen de 7 EAN's verkoopbaar | S | alles hierboven |

WP1–WP6 kunnen zonder fulfilment. WP8 en WP9 hebben E-Freight/ChannelDock nodig.

## 11. Open punten voor Renard
1. **WP1 nu?** Mag de testbetaling uit de regio (of een wachtwoord op de shop) voordat iemand gratis bestelt?
2. CAT6 plat 2 m: € 14,95 (live) of € 10,95 (overdracht)?
3. Moeten alleen de 7 start-EAN's bij livegang bestelbaar zijn, of alle 166 (zonder voorraadbeheer = oververkooprisico)?
4. Medusa-admin bekijken: kan dat vanaf je eigen computer (browserpaneel in de desktop-app), of zal ik in de cloud met jou een andere route opzetten?

## 12. Stand werkpakketten (03-12-2026) — alles draft-PR, niets gemerged/gedeployed

### WP1-controle (read-only, na admin-wijziging Renard)
- Alle 676 landcodes geprobeerd op de storefront: alleen `nl` en `be` geven 200, de rest stuurt door (307) → geen andere regio's mét landen. Regio's zonder land: ⚪ niet te zien (publishable key is niet publiek).
- 🔴 NL en BE tonen nog "Handmatige betaling (test)". Selecteren + "Verder naar controleren" lukte (stap review, knop "Bestelling plaatsen" zichtbaar; **niet** geklikt). Dus **niet** bewezen dat afrekenen dicht is.
- Oorzaak storefront: betaalproviders worden permanent gecachet (force-cache). Fix in storefront-PR #36 (5 min cache + `pp_system_default` verborgen tenzij `NEXT_PUBLIC_SHOW_TEST_PAYMENT=true`). Backend accepteerde de testbetaal-sessie ook nog → admin-instelling nogmaals controleren.

### PR's
| WP | rc-medusa | rc-storefront | Getest |
|---|---|---|---|
| Mollie (iDEAL/Bancontact) | #5 | #36 | unit + smoke (providers geregistreerd), build/CI groen. Geen echte Mollie-call (api.mollie.com geblokkeerd) |
| Redis (met fallback) | #6 | – | boot in 3 modi lokaal. Conflict met #5 op `modules:` → `[...redisModules, ...paymentModule]` |
| Mails Resend (order, verzending, wachtwoord-reset NL) | #7 | #37 | unit + previews + smoke; niet echt verstuurd |
| Staffelkorting 2/4/8 = 4/8/12 % | #8 | – (vlag bestaat al) | script lokaal getest, nog niet live gedraaid |
| Retouradres E-Freight NL+BE | – | #38 | specs + build/CI groen; CONCEPT-label blijft |
| CI + monitoringvoorstel | #9 | – | workflow lokaal nagespeeld; Actions staat uit op rc-medusa |
| Voorraad E-Freight (voorbereiding) | #10 | – | lokaal: locatie, items, oververkoop geweigerd. Niet live gedraaid |
| Afmetingen-import | #11 | – | lokaal: dry-run/apply/idempotent. Bron-CSV nodig |

### Admin-klikken Mollie (pas ná merge + deploy #5/#36 én `MOLLIE_API_KEY` in Coolify)
Settings → Regions → **Netherlands** → ⋯ → **Edit** → Payment Providers: vink `pp_mollie_ideal` en `pp_mollie_bancontact` aan, `pp_system_default` uit → **Save**. Daarna testbestelling met Mollie-testmodus.
Let op: Medusa zet een verwijderde provider niet automatisch uit; koppel Mollie pas aan de regio als de key staat.

### DNS voor Resend (rcchoice.nl) — exacte waarden pas zichtbaar na "Add domain" in Resend
Resend heeft nu **geen** domein. Na toevoegen (regio eu-west-1) geeft Resend:
- TXT `resend._domainkey` → DKIM-sleutel (uniek)
- MX `send` → `feedback-smtp.eu-west-1.amazonses.com` (prio 10)
- TXT `send` → `v=spf1 include:amazonses.com ~all`
- Aanbevolen: TXT `_dmarc` → `v=DMARC1; p=none;`
Bestaande MX/SPF op het hoofddomein blijven ongemoeid (records zitten op subdomein `send`).

### Env-variabelen (Coolify, namen — geen waarden in repo)
Backend: `MOLLIE_API_KEY`, `MEDUSA_BACKEND_URL`, `STOREFRONT_URL`, `RESEND_API_KEY`, `RESEND_FROM`, `RESEND_REPLY_TO`, `REDIS_URL` (+ `MEDUSA_REDIS_MODULES=false` als noodschakelaar).
Storefront: `NEXT_PUBLIC_SHOW_TEST_PAYMENT=false`, `NEXT_PUBLIC_SHOW_TIER_DISCOUNT` (pas na staffeltest), `NEXT_PUBLIC_STRIPE_KEY` kan weg.

## 13. Merge- en deployplan (opgesteld 03-12-2026 — niets gemerged/gedeployed)

### Besluiten Renard (03-12)
- CAT6 plat 2 m = **€ 14,95** (live is juist, niets wijzigen).
- "p/a E-Freight" op retouradres = akkoord (#38 ongewijzigd).
- Livegang: **alle 166 zichtbaar, alleen bestelbaar met vrije E-Freight-voorraad**, start met de 7 EAN's → voorraadscript met `rest-op-nul` (#10).
- WP1 bevestigd: regio Netherlands (NL+BE) Payment Providers "–".

### 13.1 Start de backend veilig zónder nieuwe env-variabelen? (lokaal getest)
Getest zoals de Dockerfile: `medusa build` → `db:migrate` → `medusa start`, verse database, alle backend-PR's samen (lokale integratiebranch).

| PR | Zonder nieuwe vars | Bewijs |
|---|---|---|
| #12 Mollie + Redis (vervangt #5/#6) | ✅ Mollie uit, Redis-modules uit | /health 200, /app 200. **Fix:** Redis-modules nu opt-in (`MEDUSA_REDIS_MODULES=true` nodig), anders zouden ze vanzelf aangaan als `REDIS_URL` al in Coolify staat |
| #7 Mails | ✅ geen notificatiemodule | echte testorder lokaal afgerond → log "Orderbevestiging overgeslagen", backend blijft 200 |
| #8 Staffel, #10 Voorraad, #11 Afmetingen | ✅ alleen scripts, draaien niet vanzelf | build groen |
| #9 CI | ✅ geen runtime-effect | – |
| Storefront #36/#37/#38 | ✅ testbetaling verborgen tenzij vlag | build/specs groen. **Fix #36:** bij 0 betaalmethoden stond er een losse "0"; nu NL-melding "Online betalen is op dit moment nog niet beschikbaar" |

Ook getest: dummy `MOLLIE_API_KEY` + `RESEND_API_KEY` → start, providers geladen. `MEDUSA_REDIS_MODULES=true` met bereikbare Redis → 4 modules verbonden.
⚠️ `MEDUSA_REDIS_MODULES=true` met **onbereikbare** Redis → backend start **niet** (daarom opt-in en als laatste stap).
Geen enkele PR bevat database-migraties → rollback = alleen code terugzetten.
Conflicten opgelost: #7 bevat #12, storefront #37 bevat #36 → **die volgorde aanhouden**.
Niet getest: echte Mollie-betaling en echte mail (hosts geblokkeerd in testomgeving), Coolify-healthcheck/rolling-deploy-instelling (geen toegang).

### 13.2 Env-variabelen (eerst zetten; huidige code negeert ze, dus veilig vooraf)
**Backend-service (api.rcchoice.nl):**
| Naam | Voorbeeld (geen echte key) | Wanneer |
|---|---|---|
| `MOLLIE_API_KEY` | `test_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx` | vóór stap 2 (eerst test-, bij livegang `live_…`) |
| `MEDUSA_BACKEND_URL` | `https://api.rcchoice.nl` | optioneel (dit is de default) |
| `STOREFRONT_URL` | `https://shop.rcchoice.nl` | optioneel (default) |
| `RESEND_API_KEY` | `re_xxxxxxxxxxxxxxxx` | vóór stap 5, pas als het domein in Resend "Verified" is |
| `RESEND_FROM` | `RC CHOICE <bestellingen@rcchoice.nl>` | optioneel (default) |
| `RESEND_REPLY_TO` | `service@renardcommerce.com` | optioneel (default) |
| `REDIS_URL` | `redis://<redis-service>:6379` | bestaat mogelijk al — controleren |
| `MEDUSA_REDIS_MODULES` | `false` → in stap 8 `true` | pas in stap 8 |

**Storefront-service (shop.rcchoice.nl)** — `NEXT_PUBLIC_*` worden bij de build ingebakken → na wijzigen opnieuw deployen:
| Naam | Waarde |
|---|---|
| `NEXT_PUBLIC_SHOW_TEST_PAYMENT` | `false` (of weglaten) |
| `NEXT_PUBLIC_SHOW_TIER_DISCOUNT` | `false` tot stap 9 |
| `NEXT_PUBLIC_STRIPE_KEY` | verwijderen (niet meer gebruikt) |

### 13.3 Volgorde (één stap tegelijk; pas door bij groene check)
Standaardchecks: **B** = `https://api.rcchoice.nl/health` geeft `OK` + `/app` laadt · **S** = `https://shop.rcchoice.nl/nl` 200 + productpagina laadt · **C** = product in winkelwagen → checkout → adres → verzending → betaalstap zichtbaar (**niet** afrekenen, behalve in stap 4).
Standaard-rollback: GitHub → gemergde PR → **Revert** → nieuwe PR mergen → deploy; of in Coolify de vorige deployment opnieuw deployen. Geen migraties, dus geen database-rollback nodig.

| Stap | Actie | Check | Rollback |
|---|---|---|---|
| 1 | Merge **#9** (CI + fix Test CLI npm) | CI-run groen op master; daarna master in de andere PR-branches mergen → hun CI draait | Revert |
| 2 | Merge **#12** (Mollie + Redis) → deploy backend | B + Coolify-log: geen error, `pp_mollie_ideal` geladen. S en C ongewijzigd | Revert, of `MOLLIE_API_KEY` leeg + redeploy |
| 3 | Merge storefront **#36** → deploy storefront | S + C: betaalstap toont "Online betalen is … nog niet beschikbaar", geen testbetaling | Vorige deployment in Coolify |
| 4 | Admin: Mollie aan de regio koppelen (zie 13.4) | C: iDEAL + Bancontact zichtbaar → testbetaling in Mollie-testmodus → order in admin "Betaald" | Providers weer uitvinken (Save) |
| 5 | Merge **#7** (mails) → deploy backend | B + "Wachtwoord vergeten" voor eigen account → mail komt aan | `RESEND_API_KEY` leeg + redeploy (mails uit), of Revert |
| 6 | Merge storefront **#37** → deploy | `/nl/wachtwoord-vergeten` 200, resetlink werkt | Vorige deployment |
| 7 | Merge storefront **#38** → deploy | `/nl/content/retourneren` toont Vanadiumweg 13 | Vorige deployment |
| 8 | Redis: `MEDUSA_REDIS_MODULES=true` → redeploy backend | B + log 4× "Connection to Redis … established" | `MEDUSA_REDIS_MODULES=false` + redeploy |
| 9 | Merge **#8**, **#10**, **#11** (alleen scripts). Uitvoeren pas na akkoord: staffel dry-run → `apply` → testwinkelwagen 2/4/8 st → storefront-vlag `NEXT_PUBLIC_SHOW_TIER_DISCOUNT=true`. Voorraad: dry-run → `apply rest-op-nul` met verse E-Freight-CSV | per script dry-run-output eerst naar Renard | staffel: promoties op inactief in admin; voorraad: script opnieuw met oude stand |

Sluit #5 en #6 na stap 2 (vervangen door #12).

### 13.4 Admin-klikken Mollie (stap 4)
`https://api.rcchoice.nl/app` → **Settings** → **Regions** → **Netherlands** → **⋯** → **Edit** → **Payment Providers**: kies `pp_mollie_ideal` en `pp_mollie_bancontact` (niet `pp_system_default`) → **Save**.

### 13.5 NODIG VAN RENARD (gesorteerd)
**Kan NU (verandert niets live):**
1. ~~GitHub Actions aanzetten~~ — staat aan (03-12). #9 is groen (CI + Test CLI yarn/npm/pnpm). Andere PR's krijgen de werkende CI pas na merge van #9 (daarna master in die branches mergen).
2. Mollie: Dashboard → **Developers** → **API keys** → test-key kopiëren → als `MOLLIE_API_KEY` in Coolify backend (niet deployen).
3. Resend: **Domains** → **Add Domain** → `rcchoice.nl`, regio EU (Ireland) → de getoonde DNS-records doorgeven (DNS = jouw akkoord) → wachten op "Verified" → **API Keys** → Create (Sending access, domein rcchoice.nl) → `RESEND_API_KEY` in Coolify backend.
4. Coolify backend: bestaat `REDIS_URL` al en wijst die naar een draaiende Redis? Zet `MEDUSA_REDIS_MODULES=false`.
5. Coolify storefront: `NEXT_PUBLIC_STRIPE_KEY` weghalen, `NEXT_PUBLIC_SHOW_TEST_PAYMENT=false`.
6. Coolify: database-backup maken vóór stap 2 (voorzorg).

**Na merge (in volgorde 13.3):**
7. Merges #9 → #12 → sf #36 → admin Mollie (13.4) → #7 → sf #37 → sf #38.
8. Stap 4: testbetaling in Mollie-testmodus doen.
9. Stap 8: `MEDUSA_REDIS_MODULES=true`.
10. Akkoord + E-Freight-CSV voor voorraad (`rest-op-nul`); akkoord staffel live; afmetingen-CSV.

## 14. Stand 04-12-2026 + voorbereiding storefront #36 en healthcheck

### Gedaan
- #9 (CI) en #12 (Mollie + Redis, Redis uit via `MEDUSA_REDIS_MODULES=false`) gemerged. Redeploy rc-medusa 570c8f6 door Renard: ~1 min Bad Gateway bij opstarten, daarna /health OK, admin nieuwe build, shop /nl en /be 200.
- Coolify rc-medusa: `MOLLIE_API_KEY` (test), `RESEND_API_KEY` (domein verified), `MEDUSA_BACKEND_URL`, `STOREFRONT_URL`, `MEDUSA_REDIS_MODULES=false`; `REDIS_URL` bestond al. DB-back-up gemaakt.

### Storefront #36 — env in Coolify (rc-storefront) VÓÓR de merge zetten
Storefront deployt automatisch na merge en `NEXT_PUBLIC_*` worden bij de **build** ingebakken → eerst env goed, dan mergen.
| Naam | Actie | Waarde | Build-variabele |
|---|---|---|---|
| `NEXT_PUBLIC_SHOW_TEST_PAYMENT` | toevoegen | `false` | ja |
| `NEXT_PUBLIC_STRIPE_KEY` | weghalen (als aanwezig) | – | ja |
| `NEXT_PUBLIC_MEDUSA_PAYMENTS_PUBLISHABLE_KEY` / `_ACCOUNT_ID` | weghalen (als aanwezig) | – | ja |
| `NEXT_PUBLIC_SHOW_TIER_DISCOUNT` | laten / `false` | `false` | ja |
| `MEDUSA_BACKEND_URL`, `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`, `NEXT_PUBLIC_BASE_URL`, `NEXT_PUBLIC_DEFAULT_REGION` | niet aanraken | bestaand | ja |
Zonder Stripe-key laadt de checkout geen js.stripe.com meer; de Stripe-code wordt alleen gebruikt bij een Stripe-provider (die er niet is).

Na merge + auto-deploy: checkout → betaalstap toont "Online betalen is op dit moment nog niet beschikbaar" (geen testbetaling). Daarna Mollie koppelen (§13.4). Betaalmethoden worden max. 5 min gecachet → na koppelen tot 5 min wachten.
Rollback: Coolify rc-storefront → Deployments → vorige deployment → Redeploy (of Revert-PR).

### Healthcheck rc-medusa (Coolify → rc-medusa → Configuration → Healthcheck)
| Veld | Waarde |
|---|---|
| Enabled | aan |
| Method | GET |
| Scheme | http |
| Host | localhost |
| Port | 9000 |
| Path | `/health` |
| Return code | 200 |
| Interval | 10 s |
| Timeout | 5 s |
| Retries | 6 |
| Start period | 180 s (start = build + migratie + start, nu ~1 min) |
Voorwaarden rolling update (Coolify-docs): healthcheck slaagt, standaard containernaam, **geen host-poortmapping**, geen Docker Compose.
`node:20-alpine` heeft geen curl → eerst PR #13 (curl in de image) mergen + deployen, dán healthcheck aanzetten; anders blijft de nieuwe container "unhealthy".
Later te overwegen: `medusa build` in de image-build i.p.v. bij containerstart (snellere start, kortere overlap).

## 15. Zelfstandige ronde 04-12 (niets gemerged/gedeployed)

Live sinds 04-12: rc-medusa #9 (CI), #12 (Mollie + Redis, Redis uit); storefront #36 (Mollie-betaalstap). Checkout NL tot betaalstap gecontroleerd: melding "Online betalen is … nog niet beschikbaar", geen testbetaling.

### 15.1 Stripe-script weg — storefront #39
- Oorzaak: `import { loadStripe } from "@stripe/stripe-js"` laadt js.stripe.com al bij import. Nu `@stripe/stripe-js/pure` + type-only imports. Bewezen met runtime-test (1 → 0 script-tags) + regressietest.
- `test:specs` gebruikt nu een glob (`src/lib/**/*.test.ts`); #37 en #38 idem → de drie storefront-PR's mergen in elke volgorde zonder conflict (gecontroleerd: 91 tests groen samen).
- Geen env-wijziging nodig.

### 15.2 Mails klaar voor live — rc-medusa #7 + storefront #37
- #7 conflictvrij met master (na #12): alleen mailwijzigingen.
- Huisstijl gelijk aan de storefront (paper/bone/ink/gold, logo RC CHOICE), preheader, retourlink per land, handelsnaam + KvK, "Beantwoord deze e-mail", landnaam voluit. Previews: `docs/mail-previews/`.
- Afzender standaard `RC CHOICE <noreply@rcchoice.nl>`, reply-to `service@renardcommerce.com`. In Coolify staat geen `RESEND_FROM` → default wordt gebruikt (domein rcchoice.nl is verified).
- Mergevolgorde: rc-medusa #7 → deploy → storefront #37 (wachtwoord-pagina's). Check: "Wachtwoord vergeten" op eigen account → mail in Resend → Emails.

### 15.3 Spoor C: ChannelDock-koppeling — rc-medusa #14 (UIT)
- Module `channeldock` achter `CHANNELDOCK_ENABLED=false`. Order → ChannelDock precies één keer (slot + metadata + zoeken op referentie), annulering alleen vóór verzending, tracking via webhook `https://api.rcchoice.nl/hooks/channeldock` (HMAC) → zending + verzendmail, voorraadsync alleen vrij E-Freight (apart: `CHANNELDOCK_STOCK_SYNC`), vangnet-job elke 15 min.
- Getest: 21 unit-tests met mocks + integratie op lokale DB met echte Medusa-workflows + webhook-route lokaal. Geen echte API-call.
- ⚠️ Exacte ChannelDock-paden/velden/handtekening niet publiek → te verifiëren met de Postman-docs (lijst in `docs/CHANNELDOCK.md`).
- Env-namen en aanzetplan: `docs/CHANNELDOCK.md`.

### 15.4 Voorraad (#10) en afmetingen (#11) sluiten aan op #14
- #10 = eenmalige inrichting (locatie, manage_inventory, start-CSV, `rest-op-nul`); #14 houdt daarna bij. Volgorde: eerst #10, dan sync aan.
- #11: gewicht (gram, incl. verpakking) gaat per orderregel mee naar ChannelDock.
- Handmatige dry-run voorraadsync: `scripts/channeldock-voorraad.ts` (in #14).

### 15.5 Klantreis (A9) — storefront #40
- **Filters** op /store: categorie, lengte, aansluiting (URL-parameters, met aantallen, "Filters wissen", lege staat). Lengte/aansluiting alleen bij eenduidige waarde (133/166 producten hebben een lengte, 73/166 een aansluiting). Gefilterde pagina's: noindex + canonical zonder filters (alleen als SEO aan staat).
- **Bug live gevonden + gefixt:** onbekende product-URL gaf **500** i.p.v. 404 (`/nl/products/<onbekend>`). Categorie/collectie/pagina gaven al 404.
- **Account:** geannuleerde order toont nu "Geannuleerd" (was "Nog niet verwerkt"); status op orderkaart; "+N more" vertaald.
- Retourpagina met E-Freight-adres: zit in storefront #38 (al klaar).
- Getest lokaal op 375 px + desktop (filters, 404, foutpagina, registreren/inloggen, orderoverzicht/-detail). Alle storefront-PR's samen (#37, #38, #39, #40): geen conflict, 98 tests groen, tsc OK.
- Open (wacht op Renard): blok "Bestelling koppelen" vraagt een Bestel-ID dat klanten niet kennen → weglaten of uitleggen?

### 15.6 SEO achter vlag (A6) — storefront #41 (indexering blijft UIT)
- Bestond al: titles/meta, canonicals, BreadcrumbList, Product-JSON-LD, sitemap, robots Disallow + `X-Robots-Tag: noindex` zolang `NEXT_PUBLIC_SITE_INDEXABLE≠true`.
- Nieuw: hreflang nl-NL/nl-BE/x-default (vlag aan), Product-schema `OutOfStock` bij niet-bestelbaar (was altijd InStock) + GTIN-controle, sitemap met hreflang, robots.txt → sitemap (alleen indexeerbaar).
- Lokaal getest in 3 standen (zie PR-tabel). Met vlaggen uit = huidige live-situatie.
- Aanzetten later: `NEXT_PUBLIC_SEO_ENABLED=true` (build+runtime) → redeploy; `NEXT_PUBLIC_SITE_INDEXABLE=true` pas bij commerciële livegang.

### 15.7 Beveiligingscheck (read-only) — `docs/BEVEILIGING.md`
- Hoog: **geen rate-limit** op inloggen/wachtwoord-reset (lokaal aangetoond); **`supersecret`-fallback** voor JWT/COOKIE-secret (Renard: check in Coolify dat ze gezet zijn).
- Middel: ADMIN/AUTH_CORS live = `http://localhost:9000` (standaardwaarde); security-headers ontbreken (HSTS, frame-ancestors, nosniff); admin publiek zonder 2FA.
- Laag: 307 i.p.v. 301 naar https; voorbeeldroutes `/store/custom`, `/admin/custom`.
- Niets aangepast; fixes pas na akkoord.

## 16. Mergeronde 04-12 (gestopt na #39)
- Besluiten Renard: rate-limit als code (→ rc-medusa #15), "Bestelling koppelen" weg (→ storefront #42), CORS-wijziging naar beveiligingsfase, ChannelDock/voorraad/afmetingen/staffel later.
- Storefront #39 gemerged (1c8cb4d) en live: Stripe-requests 1 → 0; /nl, /be, store, product 200; checkout tot betaalstap.
- **Gestopt:** de betaalstap toont nu **iDEAL en Bancontact** (Mollie) i.p.v. de melding "Online betalen is nog niet beschikbaar" (nulmeting vlak vóór de merge: melding wél). #39 raakt de providerlijst niet; de lijst komt uit de Medusa-regio (cache 5 min). Waarschijnlijk is Mollie in de admin aan de regio gekoppeld. Als `MOLLIE_API_KEY` nog een **test**-key is, kan een klant met een testbetaling een order plaatsen zonder echt te betalen. Niets meer gemerged; wacht op Renard.
- Bekend, ongewijzigd: onbekend product geeft nog 500 (fix in #40).
- **Vervolg 04-12 (na akkoord Renard: Mollie-test bewust gekoppeld, risico geaccepteerd):**
  - storefront #38 (retouradres E-Freight), #40 (klantreis), #41 (SEO achter vlag) gemerged, elk na auto-deploy live gecontroleerd: /nl, /be, store, product 200; checkout tot betaalstap (iDEAL/Bancontact, geen testbetaling, geen Stripe); onbekend product nu **404** (sinds #40); filters live (166 producten, lengte 2 m → 20); SEO-vlag uit → geen hreflang, robots Disallow, sitemap leeg, noindex.
  - rc-medusa #7 (mails) en #13 (curl) gemerged, **niet gedeployed**; master-CI groen, API-health stabiel. Wacht op redeploy door Renard, daarna storefront #37.
  - #14 (ChannelDock) bijgewerkt met master: modules-regel = redis + payment + notification + channeldock; 37 unit-tests groen.
  - Nog niet mergen (beveiligingsfase): rc-medusa #15 (rate-limit), storefront #42.
- **Na redeploy rc-medusa (#7 + #13):** health OK, admin-loginpagina rendert (0 JS-fouten), auth fout wachtwoord 401, shop + checkout ongewijzigd goed. JWT/COOKIE-secrets bevestigd door Renard (lang, willekeurig) → beveiliging #2a afgevinkt.
- **Storefront #37 gemerged + live:** link "Wachtwoord vergeten?" op inlogpagina, /nl en /be/wachtwoord-vergeten en /wachtwoord-herstellen 200, formulier met niet-bestaand adres geeft neutrale melding (geen account-enumeratie); Resend: geen mail verstuurd (zoals verwacht). 375 px + desktop, 0 JS-fouten.
