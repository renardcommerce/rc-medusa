# ChannelDock-koppeling (Medusa → ChannelDock → E-Freight)

**Status: gebouwd en getest met mocks; staat UIT (`CHANNELDOCK_ENABLED=false`). Nog geen enkele echte API-call gedaan.**

## Wat het doet
| Stroom | Trigger | Gedrag | Idempotent |
|---|---|---|---|
| Order → ChannelDock | `order.placed` + vangnet-job elke 15 min (orders laatste 7 dagen) | Alleen betaalde, niet-geannuleerde orders. CD-order-id in `order.metadata.channeldock_order_id` | Slot per order + metadata-check + zoeken op externe referentie (Medusa-order-id) vóór aanmaken. POST wordt nooit blind herhaald |
| Annulering | `order.canceled` | Annuleert in CD **alleen als nog niet verzonden**; anders waarschuwing in log (handmatig → retour) | Status-check vooraf |
| Tracking terug | Webhook `POST https://api.rcchoice.nl/hooks/channeldock` | HMAC-handtekening verplicht. Fulfilment + zending in Medusa met track & trace → verzendmail (#7) | Zending-id in `order.metadata.channeldock_shipment_ids`; dubbele webhook = no-op |
| Voorraad | Job elke 15 min, alleen met `CHANNELDOCK_STOCK_SYNC=true` | Absolute stand op Medusa-locatie "E-Freight" = **vrij E-Freight** (fysiek − gereserveerd − buffer, ≥ 0). LVB, onderweg en andere locaties tellen nooit mee | Absolute stand; tweede run = 0 wijzigingen. Storing bij CD → niets gewijzigd. SKU niet in CD → niet aangeraakt |

Oververkoop-guard: Medusa trekt eigen reserveringen (nog niet verzonden webshoporders) nog eens af van de stand → liever tijdelijk iets te weinig tonen dan oververkopen. Plus `manage_inventory=true`/`allow_backorder=false` (#10).

## Samenhang met #10 (voorraad) en #11 (afmetingen)
- **#10 `scripts/voorraad-efreight.ts`** = eenmalige inrichting: locatie "E-Freight", `manage_inventory=true`, `allow_backorder=false`, startvoorraad uit CSV; met `rest-op-nul` krijgen alle overige varianten een niveau 0 (zichtbaar, niet bestelbaar — besluit 03-12).
- Daarna houdt **deze koppeling** de stand bij (job, of handmatig `scripts/channeldock-voorraad.ts`, standaard dry-run). Die werkt alleen niveaus bij die al bestaan op "E-Freight" → **eerst #10, dan pas `CHANNELDOCK_STOCK_SYNC=true`**.
- **#11 afmetingen-import** vult `weight` (gram) per variant; die gaat per orderregel mee naar ChannelDock (`weight_g`, alleen als gevuld).

## Env-variabelen (Coolify → rc-medusa)
| Naam | Voorbeeld | Nodig |
|---|---|---|
| `CHANNELDOCK_ENABLED` | `false` → pas `true` na test | ja |
| `CHANNELDOCK_API_URL` | `https://channeldock.com/portal/api/v2/seller` | default |
| `CHANNELDOCK_API_KEY` | (uit ChannelDock) | ja |
| `CHANNELDOCK_API_SECRET` | (uit ChannelDock) | ja |
| `CHANNELDOCK_WEBHOOK_SECRET` | (zelf kiezen/uit ChannelDock) | ja, voor tracking |
| `CHANNELDOCK_STOCK_SYNC` | `false` → later `true` | apart aan te zetten |
| `CHANNELDOCK_STOCK_LOCATION` | `E-Freight` (naam zoals in CD) | default |
| `CHANNELDOCK_STOCK_BUFFER` | `0` of `1` | optioneel |
| `MEDUSA_STOCK_LOCATION` | `E-Freight` | default |

Sleutels: ChannelDock → Settings → API keys (seller: `channeldock.com/portal/public/settings/api_keys`). Aparte key voor de webshop.
Webhook: ChannelDock → Settings → API & Webhooks → URL `https://api.rcchoice.nl/hooks/channeldock`, met secret.

## ⚠️ Te verifiëren vóór aanzetten

**Update 11-12:** de API-docs zijn publiek (docs.channeldock.com). Punten 1–4 zijn nagekeken; de code wijkt op 9 punten af. Zie `docs/CHANNELDOCK-SESSIE.md` (eerst een code-PR, daarna pas aanzetten).

1. Paden in `src/modules/channeldock/client.ts` → `CD_PATHS` (alleen `/searchorder` is publiek bevestigd).
2. Veldnamen order-body (`toCdPayload`) en antwoorden (`fromCdOrder`, `getStock`).
3. Auth: headers `api_key`/`api_secret` en/of Basic auth (we sturen beide).
4. Webhook: header `X-Channeldock-Signature` = HMAC-SHA256 hex van de body? Payload-velden (`parseShipmentEvent` is tolerant).
5. Hoe CD de E-Freight-voorraad per locatie teruggeeft (naam van de locatie).
6. Of E-Freight orders uit CD automatisch oppakt (bevestiging Renard/E-Freight).

## Getest
- 21 unit-tests met mock-ChannelDock en nep-fetch (dubbel/parallel event, crash-herstel, onbetaald, annulering vóór/na verzending, handtekening, payload, dubbele zending, voorraad alleen E-Freight/buffer/onbekende SKU, 429/500-gedrag, geen blinde POST-retry).
- Integratie op lokale testdatabase met echte Medusa-workflows + mock-client: 3 parallelle events → 1 CD-order; webhook 2× → 1 fulfilment + zending met track & trace; annulering; voorraad 10→7 (alleen vrij E-Freight), 2e run 0 wijzigingen, CD-storing → niets gewijzigd.
- Webhook-route op lokale server: vlag uit 404, foute handtekening 401, juiste 200, niet-webshop-event genegeerd.

## Aanzetplan (na verificatie, met akkoord)
1. Keys + webhook-secret in Coolify, `CHANNELDOCK_ENABLED=true`, `CHANNELDOCK_STOCK_SYNC=false`.
2. Eén testorder (eigen adres) → precies één order in CD, juiste EAN/aantal.
3. E-Freight verzendt → webhook → zending + verzendmail.
4. Voorraadsync eerst dry-run (script), daarna `CHANNELDOCK_STOCK_SYNC=true`.
Rollback: `CHANNELDOCK_ENABLED=false` + redeploy.

## Noodrem voorraad

Zou een sync meer dan de helft van de SKU's die nu voorraad hebben ineens naar 0 zetten (vanaf 10 SKU's), dan wordt er niets toegepast en logt de job een fout. Dat wijst eerder op een storing of half antwoord van ChannelDock dan op echte verkoop. Zie `stockPlanBlockReason` in `logic.ts`.
