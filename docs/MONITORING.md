# Monitoring en foutlogging — voorstel (WP6)

Stand 03-12-2026: er is geen uptime-monitoring of foutlogging (geen Sentry, geen uptime-check). Alles hieronder is een **voorstel**. Niets is ingericht.

## 1. Uptime (eerst, klein, gratis)

| Check | URL | Interval | Verwacht |
|---|---|---|---|
| Backend health | `https://api.rcchoice.nl/health` | 1 min | 200 |
| Storefront NL | `https://shop.rcchoice.nl/nl` | 1 min | 200 en tekst "RC CHOICE" (keyword-check, want een foutpagina geeft ook 200) |
| Storefront BE | `https://shop.rcchoice.nl/be` | 5 min | 200 |
| Admin | `https://api.rcchoice.nl/app` | 5 min | 200 |
| SSL-verloop | shop/api/cdn.rcchoice.nl | dag | > 14 dagen geldig |

**Optie A (aanbevolen): Uptime Kuma als dienst in Coolify.** Self-hosted, gratis, alerts via e-mail/Telegram. Nadeel: draait op dezelfde server, dus valt de server uit, dan valt ook de monitor uit.
**Optie B: externe dienst** (bv. Better Stack of UptimeRobot, gratis tier). Die ziet een volledige serveruitval wel. Aanbevolen als tweede laag.

## 2. Foutlogging

- **Storefront (Next.js):** Sentry (`@sentry/nextjs`), alleen fouten (geen session replay), DSN via env. Vangt o.a. checkout- en betaalfouten.
- **Backend (Medusa):** `instrumentation.ts` staat al klaar voor OpenTelemetry. Sentry kan via `@sentry/node` met `SENTRY_DSN` via env. Belangrijk voor mislukte Mollie-webhooks, mails en de ChannelDock-koppeling.
- **Logs:** Coolify bewaart containerlogs. Spreek af hoe lang (minimaal 14 dagen).

## 3. Alerts die ertoe doen (fase 2)

- Health-check 2× achter elkaar rood → direct alert.
- Mollie-webhook geeft fouten of order-plaatsing faalt (Sentry-regel).
- Geen order-mail verstuurd binnen 5 min na een order (Resend-log).

## Benodigd van Renard
- Keuze A/B (of beide) en een alert-kanaal (e-mail of Telegram).
- Bij Sentry: een (gratis) account en twee DSN's (storefront + backend), als env-variabelen in Coolify.
