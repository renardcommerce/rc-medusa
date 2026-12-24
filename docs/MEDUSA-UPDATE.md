# Update van Medusa 2.14.1 naar 2.25.4

Voorbereid op 24-12-2026. Mergen en redeployen doet Renard.

## Wat verandert er
- Medusa 2.25.4, Node 22, React 19 en Vite 7 (admin).
- De image installeert precies de versies uit `yarn.lock` en draait niet meer als root.
- De migratie stelt geen vragen meer (`--execute-safe-links --execute-safe-search`). Zonder die vlaggen
  bleef hij in de proef hangen op `product_variant_inventory_item` en was de backend niet gestart.
- **Verkoopkanaal (gevonden 24-12-2026 op een kopie van de echte database):** 116 van de 166 producten, waaronder 7 van de
  14 bestelbare, hebben geen verkoopkanaal. 2.14 slaat dat filter over zolang er één kanaal is, 2.25 filtert altijd: ze zouden
  uit de shop verdwijnen. `src/migration-scripts/koppel-verkoopkanaal.ts` koppelt ze één keer aan het standaardkanaal, tijdens de
  migratie en dus vóór de start. Dit wijzigt productdata: alleen mergen na "ja" van Renard op dit punt.
- CI bouwt en start nu de echte image. `storefront-contract.spec.ts` loopt de hele bestelroute door met
  de velden die de shop vraagt.

## Volgorde
1. De storefront-PR "Menu: klaar voor nieuwe Medusa-versie" moet live staan. Anders raakt het menu leeg.
2. Rustig moment kiezen. De backend is tijdens build en migratie enkele minuten weg; de shop toont dan
   pagina's uit de cache, maar bestellen kan niet.
3. Coolify → de Postgres van rc-medusa → Backups → **Backup now**. Wachten tot hij klaar is.
4. PR mergen, daarna Coolify → rc-medusa → **Redeploy**.
5. Log bekijken tot `Server is ready on port: 9000`.
6. Controleren: `/health`, admin-login, smoke NL en BE, checkout tot de betaalstap.
7. Bij de eerste echte bestelling: Mollie-status, bevestigingsmail en doorzetten naar ChannelDock bekijken.

## Terugdraaien
Coolify → rc-medusa → Deployments → vorige versie → **Rollback** (of revert-PR en Redeploy).
De oude versie werkt op de bijgewerkte database: in de proef is daar een bestelling mee geplaatst.
De back-up terugzetten is alleen nodig als er data beschadigd is; bestellingen van daarna gaan dan verloren.

## Getest
Lokaal op een proefdatabase (2.14.1 met demo-data, daarna bijgewerkt): migratie, bestelling met de nieuwe
en met de oude versie. Unit- en integratietests groen.

Op 24-12-2026 ook op een lokale kopie van de echte database: migratie zonder fouten in 15 s, aantallen gelijk
en alle 166 producten in de winkel-API gelijk aan live (tekst, foto's, categorieën, prijs en voorraad).

## Niet getest
Echte Mollie-betalingen, ChannelDock, mails en Redis-modules.
