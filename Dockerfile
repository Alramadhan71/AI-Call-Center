FROM node:20-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:20-alpine

WORKDIR /app

ENV NODE_ENV=production
ENV API_PORT=8787

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=build /app/dist ./dist
COPY server.mjs ./server.mjs
COPY banking-tools.mjs ./banking-tools.mjs
COPY server ./server

EXPOSE 8787

CMD ["node", "server.mjs"]
