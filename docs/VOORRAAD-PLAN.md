# Voorraad via E-Freight — plan (WP7, nog NIET uitgevoerd)

## Doel
Webshop verkoopt nooit meer dan er vrij bij E-Freight ligt (oververkoop-guard), zonder bol-LVB-voorraad aan te tasten.

## Hoe Medusa dit afdwingt (native, getest lokaal)
- `manage_inventory=true` + `allow_backorder=false` per variant + voorraadniveau op locatie **E-Freight**.
- In winkelwagen boven de voorraad → geweigerd ("Some variant does not have the required inventory"). Getest: voorraad 3 → 3 st OK, 4e geweigerd.
- Bij een order wordt voorraad gereserveerd; bij verzending afgeboekt.
- Storefront toont bij 0 al **"Niet op voorraad"** en schakelt de knop uit (`product-actions`).

## Script `src/scripts/voorraad-efreight.ts`
Standaard dry-run. Pas uitvoeren na akkoord Renard.

```bash
npx medusa exec ./src/scripts/voorraad-efreight.ts                      # alleen inventarisatie
npx medusa exec ./src/scripts/voorraad-efreight.ts csv=/pad/voorraad.csv # wat zou er gebeuren
npx medusa exec ./src/scripts/voorraad-efreight.ts csv=/pad/voorraad.csv apply
npx medusa exec ./src/scripts/voorraad-efreight.ts csv=/pad/voorraad.csv apply rest-op-nul
```

CSV: `sku;aantal` (EAN; aantal = **vrije** E-Freight-voorraad, absolute stand).

`apply` doet:
1. Locatie "E-Freight" (Vanadiumweg 13, 3812 PX Amersfoort). Is er precies één locatie, dan wordt die hernoemd (verzendopties en saleskanaal blijven gekoppeld). Bij meerdere locaties stopt het script.
2. Per SKU: inventory item hergebruiken/aanmaken + koppelen, voorraad zetten, `manage_inventory=true`, `allow_backorder=false`.
3. `rest-op-nul`: alle andere varianten ook beheerd met voorraad 0 → niet bestelbaar.

Lokaal getest (testdatabase): hernoemen locatie, bijwerken bestaand niveau, koppelen los item, nieuw item aanmaken, oververkoop geweigerd.

## Volgorde live (na akkoord)
1. Eerst dry-run op productie (zonder `apply`) → output naar Renard.
2. Keuze: alleen de 7 start-EAN's verkopen (`rest-op-nul`) of alles open laten.
3. `apply` met een verse E-Freight-export.
4. Steekproef in de shop: product met 0 → "Niet op voorraad".

## Daarna: bijhouden via ChannelDock (PR #14)
- Dit script is de **eenmalige inrichting**. Daarna houdt de ChannelDock-koppeling (#14) de stand bij: job elke 15 min met `CHANNELDOCK_STOCK_SYNC=true`, of handmatig `scripts/channeldock-voorraad.ts` (standaard dry-run).
- Die sync telt **alleen vrije E-Freight-voorraad** (fysiek − gereserveerd − buffer); LVB/onderweg nooit. Hij werkt alleen niveaus bij die op "E-Freight" bestaan → **eerst dit script (met `rest-op-nul`), dan pas de sync aan**.
- Locatienaam blijft "E-Freight" (= `MEDUSA_STOCK_LOCATION` in #14).
- Besluit 03-12: alle 166 zichtbaar, alleen bestelbaar met vrije E-Freight-voorraad, start met de 7 EAN's → `csv=… apply rest-op-nul`.

## Open / later
- Buffer: `CHANNELDOCK_STOCK_BUFFER` (#14), bv. 1, tegen race met bol.
- Storefront: aantal-kiezer begrenzen op `inventory_quantity` en de backend-foutmelding vertalen (NL).
