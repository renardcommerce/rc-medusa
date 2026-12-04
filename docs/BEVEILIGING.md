# Beveiligingscheck (read-only), 04-12-2026

Gecontroleerd met alleen GET/OPTIONS-verzoeken op live, codelezing en lokale tests op een testdatabase. **Er is niets gewijzigd.** Elke fix vraagt eerst een akkoord van Renard.

| # | Bevinding | Ernst | Bewijs | Voorstel |
|---|---|---|---|---|
| 1 | **Geen rate-limit op inloggen en wachtwoord-reset** (klant en admin). Brute force is daardoor onbeperkt, en via reset kan iemand mails laten versturen (Resend-kosten en reputatie). | **Hoog** | Lokaal met dezelfde code als live: 15× fout wachtwoord op `/auth/customer/emailpass` en `/auth/user/emailpass` gaf 15× 401 en geen enkele 429. Op live niet getest, met opzet. | Rate-limit op `/auth/*`, bijvoorbeeld 10 per minuut per IP en per e-mail. Dat kan in Coolify/Traefik (RateLimit-middleware op api.rcchoice.nl) of als Medusa-middleware met Redis. Let op: inloggen via de storefront komt van het IP van de storefront-server, dus de limiet moet ook per e-mail tellen. |
| 2 | **Fallback `"supersecret"`** voor `JWT_SECRET` en `COOKIE_SECRET` in `medusa-config.ts`. Ontbreekt de variabele, dan start Medusa stil met een bekend geheim, en dan kan iedereen admin-tokens maken. | **Hoog als de variabele ontbreekt**, anders geen risico | `jwtSecret: process.env.JWT_SECRET \|\| "supersecret"` (ook in `.env.template`). Of live de variabelen gezet zijn, is van buitenaf niet veilig vast te stellen (dat zou tokens vervalsen vereisen; niet gedaan). | (a) Renard controleert in Coolify dat `JWT_SECRET` en `COOKIE_SECRET` bestaan en lang en willekeurig zijn. (b) Codefix: in productie weigeren te starten zonder deze variabelen of met "supersecret". Klein, met test. |
| 3 | **ADMIN_CORS en AUTH_CORS staan live op `http://localhost:9000`** (de standaardwaarde, dus de variabele is waarschijnlijk niet gezet). De admin draait zelf op api.rcchoice.nl/app (dezelfde origin), dus die heeft CORS niet nodig. | Laag/middel | Een preflight vanaf Origin `http://localhost:9000` op `/admin/users` en `/auth/user/emailpass` geeft `access-control-allow-origin: http://localhost:9000` met credentials. Een pagina op localhost:9000 in de browser van een admin kan dus de live admin-API aanroepen. | In Coolify: `ADMIN_CORS=https://api.rcchoice.nl` en `AUTH_CORS=https://api.rcchoice.nl`. Eerst testen of inloggen bij de admin daarna nog werkt. |
| 4 | **Security-headers ontbreken** op shop en api: geen HSTS, geen `X-Frame-Options`/CSP `frame-ancestors` (clickjacking op checkout en admin), geen `X-Content-Type-Options: nosniff`, geen `Referrer-Policy`. `x-powered-by` (Next.js/Express) is zichtbaar. | Middel | `curl -I https://shop.rcchoice.nl/nl` en `https://api.rcchoice.nl/app` tonen geen van deze headers. | Storefront: `headers()` in `next.config.js` plus `poweredByHeader: false`. API/admin: headers via Traefik-middleware in Coolify. HSTS pas zetten als alle subdomeinen HTTPS hebben (start met `max-age=300` en bouw op). |
| 5 | **Admin publiek bereikbaar** op `https://api.rcchoice.nl/app`, zonder 2FA (Medusa heeft geen 2FA). | Middel (samen met #1) | `/app` geeft 200. | Sterk uniek wachtwoord, weinig admin-accounts. Eventueel `/app` en `/admin` afschermen op IP of met basic auth in Traefik. |
| 6 | HTTP → HTTPS gaat met **307** (tijdelijk). | Laag | `curl -I http://shop.rcchoice.nl/nl` geeft 307. | 301/308 plus HSTS (zie #4). |
| 7 | Leftover voorbeeldroutes `GET /store/custom` en `GET /admin/custom` (geven 200). | Laag | `src/api/store/custom/route.ts`, `src/api/admin/custom/route.ts` | Verwijderen. |
| 8 | Mollie-terugkeerroute `/[cc]/checkout/mollie?cart_id=…` rondt de cart af en stuurt door naar de orderbevestiging. Wie een cart-id kent, ziet die bevestiging. | Laag | Cart-id's zijn lange willekeurige ULID's en niet te raden. De Mollie-webhook vertrouwt de body niet (haalt de betaling zelf op), dat is goed. | Geen actie nodig; eventueel checken dat de cart-cookie bij de cart_id hoort. |

**Goed bevonden**
- CORS van de API staat vreemde origins niet toe (`https://evil.example` en `docs.medusajs.com` krijgen geen `allow-origin`).
- STORE_CORS staat alleen de shop toe.
- De cookies van de storefront (`_medusa_jwt`, cart) zijn `httpOnly`, `sameSite=strict` en `secure`.
- De publishable key is publiek bedoeld.
- Indexering staat uit: `X-Robots-Tag: noindex` plus robots Disallow.

**Niet gedaan:** dependency-audit. De storefront gebruikt `yarn.lock`, dus `npm audit` werkt niet. Voorstel: `yarn npm audit` in CI.

**Volgorde (voorstel)**
1. #2a: controleren in Coolify, 2 minuten.
2. #3: CORS in Coolify.
3. #1: rate-limit.
4. #4: headers.
5. #2b, #7: kleine code-PR's.
