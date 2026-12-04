FROM node:20-alpine
WORKDIR /app
# curl voor de Coolify-healthcheck (node:20-alpine heeft standaard geen curl).
RUN apk add --no-cache curl
COPY package.json .
RUN npm install --legacy-peer-deps
COPY . .
RUN npm install --legacy-peer-deps
EXPOSE 9000
ENV NODE_ENV=production
CMD npx medusa build && npx medusa db:migrate && cd /app/.medusa/server && npx medusa start
