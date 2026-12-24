# Medusa-backend (Coolify bouwt dit bestand). Node 22.22+ is verplicht vanaf Medusa 2.25.
FROM node:22.22-alpine
WORKDIR /app
# curl voor de Coolify-healthcheck (node:alpine heeft standaard geen curl).
RUN apk add --no-cache curl && chown node:node /app
# Niet als root draaien: een lek in de app geeft dan geen rechten op de hele container.
USER node
# Precies de versies uit yarn.lock, dezelfde die CI heeft getest.
COPY --chown=node:node package.json yarn.lock .yarnrc.yml ./
COPY --chown=node:node .yarn/releases ./.yarn/releases
RUN node .yarn/releases/yarn-4.12.0.cjs install --immutable
COPY --chown=node:node . .
EXPOSE 9000
ENV NODE_ENV=production
# Bouwen bij de start, zoals voorheen: de admin heeft de variabelen uit Coolify nodig.
# --execute-safe-*: nooit een vraag stellen tijdens de migratie. Zonder toetsenbord blijft
# `db:migrate` anders hangen en start de backend niet (gezien bij 2.14 naar 2.25).
CMD npx medusa build && npx medusa db:migrate --execute-safe-links --execute-safe-search && cd /app/.medusa/server && exec npx medusa start
