FROM node:20-alpine AS builder
WORKDIR /app
COPY client/package*.json ./client/
RUN npm ci --prefix client
COPY client ./client
RUN npm run build --prefix client

COPY server/package*.json ./server/
RUN npm ci --prefix server
COPY server ./server
RUN npm run build --prefix server

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/server/package*.json ./server/
RUN npm ci --omit=dev --prefix server
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist
EXPOSE 4000
CMD ["node", "server/dist/index.js"]
