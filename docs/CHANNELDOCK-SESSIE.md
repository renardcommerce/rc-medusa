# ChannelDock-sessie: voorbereiding (11-12)

Alleen uitgezocht, niets gekoppeld. De koppeling staat UIT (`CHANNELDOCK_ENABLED=false`).
Bron: de publieke API-docs van ChannelDock (docs.channeldock.com, Postman-collectie "ChannelDock API V2", gelezen op 11-12) en de publieke helppagina's. Wat daar niet staat, staat hieronder als **te bevestigen**.

## 1. Conclusie

De koppeling uit `docs/CHANNELDOCK.md` was gebouwd op aannames. Op 9 punten wijken de echte docs daarvan af. **Update: alle 9 punten zijn aangepast in de code-PR "channeldock volgens de API-docs" (koppeling blijft UIT).**

| # | Onderdeel | Nu in de code | Volgens de docs | Gevolg als we niets doen |
|---|---|---|---|---|
| 1 | Inloggen | headers `api_key` / `api_secret` + Basic auth | headers **`api-key`** / **`api-secret`** (met koppelteken) | Mogelijk 401 |
| 2 | Order aanmaken | `POST /orders`, eigen veldnamen | `POST /seller/orders`, velden `order_id`, `seq_order_id`, `order_products[{ean, quantity, price}]`, `shipping_street` / `shipping_house_number` / `shipping_zip_code` … (of `shipping_address1`) | Order geweigerd of zonder producten |
| 3 | Dubbel voorkomen | zoeken met `GET /searchorder?external_reference=` | `POST /seller/searchorder` met `order_number` (zoekt op ChannelDock-id, `order_id` of `seq_order_id`). `seq_order_id` is **uniek per seller** | Zoeken vindt niets → kans op dubbele order |
| 4 | Order ophalen | `GET /orders/{id}` | `GET /seller/orders?page=1&id=…` | Annulering kan status niet zien |
| 5 | Annuleren | `POST /orders/{id}/cancel` | Bestaat niet. `DELETE /seller/orders` met `{id}`, **alleen zolang de order niet verzonden en niet naar het fulfilmentcenter doorgezet is** | Annulering na doorzetten: handmatig bij E-Freight |
| 6 | Verzonden? | status bevat "shipped" | status heet **`shipment`** | Verzonden order wordt als "nog niet verzonden" gezien |
| 7 | Voorraad | `GET /stock?sku=` | `GET /seller/inventory?eans=…` (max 50) `&include_fulfillment_center_stock=true` → per product `fulfillment_center_stock[{center_name, total_stock, available_stock}]` | Voorraadsync leest niets |
| 8 | Track & trace (webhook) | velden bovenaan de body | body is `{event, payload}`; bij `shipment.created`: `payload.id`, `payload.remote_order_id`, `payload.seq_order_id`, `payload.track_and_trace`, `payload.track_and_trace_url`, `payload.carrier_code`, `payload.order_products` | **Alle zendingen worden genegeerd → geen verzendmail** |
| 9 | Snelheid | — | antwoord binnen **5 s**; 1.000 calls per uur per key; `X-RateLimit-Reset` is een tijdstip, geen aantal seconden | Te traag antwoord → ChannelDock probeert opnieuw (veilig, want idempotent) |

Wat al klopt: handtekening `X-Channeldock-Signature: sha256=<hex>` (HMAC-SHA256 van de ruwe body), retries alleen op GET, slot per order, noodrem voorraad.

## 2. Voorraad: alleen verlagen (besluit R 11-12)

- De webshopvoorraad is een **eenmalige** toewijzing: 1 doos per artikel.
- De sync mag die alleen **verlagen**: als E-Freight minder vrij heeft dan de webshop. Nieuwe stand = min(huidige webshopstand, vrij E-Freight − buffer).
- **Nooit verhogen of aanvullen.** Een nieuwe doos is een handmatig besluit van R (`voorraad-efreight.ts` met een CSV).
- Gevolg: de 152 artikelen op 0 blijven 0, ook als E-Freight voorraad heeft.
- EAN niet in ChannelDock, of niet gekoppeld aan E-Freight: niet aangeraakt, wel gemeld in de log.
- De noodrem blijft: zakt meer dan de helft ineens naar 0, dan gebeurt er niets.
- Melding bij lage voorraad: ingebouwd als optie, staat UIT (`LOW_STOCK_ALERT=true` om aan te zetten, drempel `LOW_STOCK_THRESHOLD`, standaard 10).

Nog te bevestigen bij ChannelDock: telt `available_stock` van E-Freight de open bol-, LVB- en Amazon-orders al mee?

## 3. Order → E-Freight, precies 1 keer

Onze kant:
- Slot per order.
- `order.metadata.channeldock_order_id`.
- Eerst zoeken, dan pas aanmaken.
- Nieuw: `seq_order_id = "RC-<ordernummer>"`. ChannelDock weigert dan zelf een tweede order met hetzelfde nummer.
- `order_id` = Medusa-order-id (begint met `order_`). Daarmee herkent de webhook onze orders, en worden bol/Amazon genegeerd.

ChannelDock-kant (R, klikroutes onder 5):
- Orders via de API zijn "handmatige orders": ze hangen niet aan een verkoopkanaal (zo staat het in de docs). **De doorstuurregel naar E-Freight moet dus ook handmatige orders pakken.** Bevestigen in de sessie.
- Een orderregel gaat alleen naar E-Freight als E-Freight genoeg voorraad heeft. Er is ook een dagelijkse afkaptijd per product.

**Besluit R (11-12), doorsturen in twee fases:**
- **Fase 1 (nu):** `auto_assign_orders` blijft UIT. R wijst elke webshoporder met de hand toe in ChannelDock ("Assign to fulfillment center" → E-Freight Forwarding BV). Medusa stuurt per nieuwe ChannelDock-order een interne mail naar service@ met het ordernummer, de zoekterm `RC-<nr>` en de klikroute. Een directe link naar de order in ChannelDock staat niet in de publieke docs; de mail linkt naar de order in de webshop-admin.
- **Fase 2 (later, na check door regie):** auto-assign aan, alleen voor de 14 EAN's, met eerst de doorstuurregels "bol.com → do not forward" en "Amazon → do not forward" vóór "handmatig → E-Freight". Daarna `CHANNELDOCK_ASSIGN_ALERT=false`.
- De seller-API heeft geen endpoint om een order aan een fulfilmentcenter toe te wijzen; Medusa doet dat dus nooit zelf.

## 4. Track & trace terug

1. E-Freight verzendt.
2. ChannelDock stuurt `shipment.created` naar `https://api.rcchoice.nl/hooks/channeldock` (ongeveer 1 minuut na het event).
3. Medusa maakt de fulfilment en de zending met de track-&-trace-code.
4. De verzendmail gaat via Resend, één keer per zending-id.

Te bevestigen: of een zending die het fulfilmentcenter aanmaakt ook een `shipment.created` naar de **seller**-webhook stuurt. De docs zeggen dat beide webhooks hem krijgen als beide het event hebben ingesteld.

Na 10 mislukte afleveringen achter elkaar zet ChannelDock de webhook op inactief en mailt R.

## 5. Wat R invult (klikroutes)

Doe dit pas ná de code-PR. Laat `CHANNELDOCK_ENABLED` op `false` staan tot stap 6.

1. **API-key** (alleen de super-admin, betaald plan): ChannelDock → Settings → API & Webhooks (`channeldock.com/portal/public/settings/api_webhook`) → nieuwe key met de naam "webshop". Zet key en secret in Coolify → rc-medusa → Environment Variables → `CHANNELDOCK_API_KEY`, `CHANNELDOCK_API_SECRET`. Niet in de chat.
2. **Webhook** (zelfde pagina): URL `https://api.rcchoice.nl/hooks/channeldock`, event `shipment.created`, secret zelf maken (lang en willekeurig). Zet hetzelfde secret in Coolify → `CHANNELDOCK_WEBHOOK_SECRET`.
3. **E-Freight als fulfilmentcenter:** controleer dat E-Freight gekoppeld is en dat de 14 EAN's daar gekoppeld zijn. Noteer de naam precies zoals ChannelDock hem toont → `CHANNELDOCK_STOCK_LOCATION`.
4. **Doorstuurregel** (fulfilmenttoewijzing; het exacte menupad staat niet in de publieke docs): regel "handmatige orders / webshop → doorsturen naar E-Freight", met de laagste prioriteit (wordt als eerste gecheckt). Per product, land NL en BE → E-Freight.
5. **Leesproef** (C, read-only, nog niets aan): C draait een script dat met de key alleen `GET /seller/inventory` doet voor de 14 EAN's en de E-Freight-voorraad toont.
6. **Aanzetten:** `CHANNELDOCK_ENABLED=true`, `CHANNELDOCK_STOCK_SYNC=false` → Redeploy.
7. **Testorder door R** (eigen adres, 1 goedkoop artikel van de 14). Klaar als er precies 1 order in ChannelDock staat en die naar E-Freight is doorgezet. Daarna komen de zending, de webhook, de track & trace in Medusa en de verzendmail.
8. **Voorraad:** eerst een dry-run van het script, en pas na "ja" van R `CHANNELDOCK_STOCK_SYNC=true`.

## 6. Amazon NL via ChannelDock (alleen het koppelstuk)

De listings doet R in een andere chat.

1. ChannelDock → Sales channels (`channeldock.com/portal/public/mychannels`) → **Add sales channel** (linksboven) → Amazon → land **Nederland** → je gaat naar de Amazon App Marketplace → **Authorise now** → inloggen bij Amazon → terug naar ChannelDock.
2. **Voorwaarden:**
   - In ChannelDock is per product SKU = EAN = barcode. Dat klopt al bij alle 166.
   - Een barcode is uniek per product.
   - Een Seller Central-account voor NL. Of dat een **Professional**-account moet zijn, staat niet in de ChannelDock-docs; te bevestigen.
3. **Productsync alleen voor de 14:** Inventory → All products → selecteer de 14 → Synchronize → activate. Geïmporteerde producten staan standaard op sync UIT; laat dat zo voor de andere 152.
4. **Doorsturen:** doorstuurregel "kanaal = Amazon → E-Freight" (FBM). FBA-regels markeert ChannelDock apart; die halen niets van je eigen voorraad af.
5. **Te bevestigen bij ChannelDock:**
   - Gaat de track & trace van E-Freight automatisch naar Amazon?
   - **Kun je een maximum per kanaal instellen voor Amazon?** In de docs bestaat dat alleen voor bol ("Max. stock amount" onder Connections → Sales channels → bol.com settings).
   - Zonder maximum ziet Amazon alle vrije voorraad, ook de LVB-doos.

## 7. Risico's

| Risico | Kans | Maatregel |
|---|---|---|
| Dubbele order bij E-Freight | Klein na de PR | Slot, metadata en zoeken, plus `seq_order_id` uniek bij ChannelDock. Bij twijfel geen nieuwe POST |
| Webhook negeert zendingen (geen verzendmail) | Zeker zonder de PR | Code-PR (punt 8). Testorder pas als die gemerged is |
| Webshop toont te veel of de LVB-doos raakt op | Zeker zonder een maximum | `webshop_max` + `lvb_reserve`, varianten zonder max niet aanraken, noodrem |
| Amazon of bol verkoopt dezelfde dozen als de webshop | Middel | ChannelDock is de centrale voorraad. Maximum per kanaal bij bol instellen; voor Amazon eerst bevestigen, anders Amazon-voorraadsync uit tot het geregeld is |
| Annulering nadat E-Freight de order heeft | Middel | Kan niet via de API. Melding in de log → R regelt het met E-Freight (retour) |
| Webhook valt uit na 10 fouten | Klein | ChannelDock mailt R. Na de fix: webhook in ChannelDock op actief zetten. De vangnet-job checkt orders elke 15 min |
| Rate limit (1.000/uur) | Klein | Sync haalt 50 EAN's per call; 14 artikelen = 1 call per 15 min |

## 8. Rollback

- **Alles uit:** Coolify → rc-medusa → `CHANNELDOCK_ENABLED=false` → Redeploy. Er wordt dan niets meer naar ChannelDock gestuurd; webhook en job doen niets.
- **Alleen de voorraad uit:** `CHANNELDOCK_STOCK_SYNC=false` → Redeploy. Zet daarna de vaste stand terug met `voorraad-efreight.ts` (CSV).
- **Amazon:** ChannelDock → Sales channels → Amazon → sync uit (of het kanaal ontkoppelen). Listings blijven bij Amazon.
- **Al aangemaakte orders in ChannelDock:** verwijderen kan zolang ze niet zijn doorgezet. Daarna via E-Freight.
