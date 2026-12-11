# ChannelDock-koppeling (Medusa → ChannelDock → E-Freight)

**Status: gebouwd volgens de publieke API-docs (docs.channeldock.com, nagekeken 11-12) en getest met mocks; staat UIT (`CHANNELDOCK_ENABLED=false`). Nog geen enkele echte API-call gedaan.**

## Wat het doet
| Stroom | Trigger | Gedrag | Idempotent |
|---|---|---|---|
| Order → ChannelDock | `order.placed` + vangnet-job elke 15 min (orders laatste 7 dagen) | Alleen betaalde, niet-geannuleerde orders. CD-order-id in `order.metadata.channeldock_order_id` | Slot per order + metadata-check + zoeken op externe referentie (Medusa-order-id) vóór aanmaken. POST wordt nooit blind herhaald |
| Annulering | `order.canceled` | Verwijdert de order in CD (`DELETE /orders`) **alleen als nog niet verzonden**. Weigert CD omdat de order al naar E-Freight is doorgezet → waarschuwing in de log, handmatig met E-Freight | Status-check vooraf |
| Tracking terug | Webhook `POST https://api.rcchoice.nl/hooks/channeldock` | HMAC-handtekening verplicht. Zending zonder trackingnummer (bv. "GEEN VERZENDREGEL") → geparkeerd: geen fulfilment, geen mail. Zending mét tracking → fulfilment + zending in Medusa → verzendmail met track & trace. Alles al verzonden → tracking aan de bestaande fulfilment + dan pas de mail | Per zending-id in `order.metadata.channeldock_shipment_ids`; dubbele webhook = no-op; geparkeerde zending wordt niet onthouden |
| Voorraad | Job elke 15 min, alleen met `CHANNELDOCK_STOCK_SYNC=true` | **Alleen verlagen** (besluit R 11-12): nieuwe stand = min(huidige webshopstand, vrij E-Freight − buffer). Nooit verhogen of aanvullen; een nieuwe doos = handmatig met `voorraad-efreight.ts`. Vrij E-Freight = `available_stock` van fulfilmentcenter E-Freight; LVB, FBA en andere centers tellen nooit mee | Tweede run = 0 wijzigingen. Storing bij CD → niets gewijzigd. EAN niet in CD of niet bij E-Freight → niet aangeraakt |
| Lage voorraad | Job dagelijks 07:00 UTC, alleen met `LOW_STOCK_ALERT=true` (standaard uit) | Mail naar `LOW_STOCK_ALERT_TO` met artikelen onder `LOW_STOCK_THRESHOLD` (10) beschikbaar, en artikelen die het afgelopen etmaal uitverkocht raakten | Eén mail per dag (idempotency-key per datum) |
| Toewijsmail (fase 1) | Na elke nieuw aangemaakte ChannelDock-order (alleen met `CHANNELDOCK_ENABLED=true`) | Interne mail naar `CHANNELDOCK_ASSIGN_ALERT_TO` (service@): ordernummer, zoekterm `RC-<nr>`, regels (EAN × aantal), klikroute "Assign to fulfillment center" → E-Freight, link naar de order in de admin. Geen naam of adres van de klant. Uit: `CHANNELDOCK_ASSIGN_ALERT=false` (fase 2) | Eén mail per order (idempotency-key) |
| Onbekende EAN | Bij order aanmaken | `unrecognized_product_policy=hold_order`: ChannelDock zet de order on-hold; de toewijsmail begint dan met "ON HOLD" | — |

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

## API volgens de docs (11-12)

Nagekeken in de publieke docs en zo gebouwd (`client.ts`, `logic.ts`):
- Auth: headers `api-key` / `api-secret`, Basic auth als reserve. 1.000 calls per uur per key.
- Order: `POST /seller/orders` ("manual order") met `order_id` = Medusa-order-id en `seq_order_id` = `RC-<ordernummer>` (uniek per seller). Zoeken: `POST /seller/searchorder` met `order_number`. Ophalen: `GET /seller/orders?page=1&id=`. Verwijderen: `DELETE /seller/orders` met `{id}`.
- Voorraad: `GET /seller/inventory?eans=…&include_fulfillment_center_stock=true` (max 50 EAN's per call).
- Webhook `shipment.created`: ChannelDock kan per order meerdere zendingen sturen (RC-7: eerst een label zonder vervoerder, daarna een "Extra shipment" met het echte label). Herstel van een order die al zonder tracking verzonden is: `src/scripts/channeldock-tracking-herstel.ts` (dry-run, geen mail tenzij `mail`).
- Webhook `shipment.created`: body `{event, payload}`; wij lezen `payload.id`, `payload.remote_order_id` (moet met `order_` beginnen), `payload.track_and_trace(_url)`, `payload.carrier_code`. Handtekening `X-Channeldock-Signature: sha256=<hex>`. ChannelDock wacht max 5 s op antwoord en probeert anders opnieuw (wij zijn idempotent).

Nog te bevestigen in de sessie (zie `docs/CHANNELDOCK-SESSIE.md`): de exacte naam van het fulfilmentcenter (`center_name` → `CHANNELDOCK_STOCK_LOCATION`), de doorstuurregel voor handmatige orders naar E-Freight, en of een zending van het fulfilmentcenter ook een `shipment.created` naar de seller-webhook stuurt.

## Getest
- 21 unit-tests met mock-ChannelDock en nep-fetch (dubbel/parallel event, crash-herstel, onbetaald, annulering vóór/na verzending, handtekening, payload, dubbele zending, voorraad alleen E-Freight/buffer/onbekende SKU, 429/500-gedrag, geen blinde POST-retry).
- Integratie op lokale testdatabase met echte Medusa-workflows + mock-client: 3 parallelle events → 1 CD-order; webhook 2× → 1 fulfilment + zending met track & trace; annulering; voorraad 10→7 (alleen vrij E-Freight), 2e run 0 wijzigingen, CD-storing → niets gewijzigd.
- Webhook-route op lokale server: vlag uit 404, foute handtekening 401, juiste 200, niet-webshop-event genegeerd.

## Aanzetplan (na verificatie, met akkoord)
1. Keys + webhook-secret in Coolify, `CHANNELDOCK_ENABLED=true`, `CHANNELDOCK_STOCK_SYNC=false`.
2. Eén testorder (eigen adres) → precies één order in CD, juiste EAN/aantal.
3. E-Freight verzendt → webhook → zending + verzendmail.
4. Voorraadsync eerst dry-run (script `channeldock-voorraad.ts`, toont alleen verlagingen), daarna `CHANNELDOCK_STOCK_SYNC=true`.
Rollback: `CHANNELDOCK_ENABLED=false` + redeploy.

## Noodrem voorraad

Zou een sync meer dan de helft van de SKU's die nu voorraad hebben ineens naar 0 zetten (vanaf 10 SKU's), dan wordt er niets toegepast en logt de job een fout. Dat wijst eerder op een storing of half antwoord van ChannelDock dan op echte verkoop. Zie `stockPlanBlockReason` in `logic.ts`.
