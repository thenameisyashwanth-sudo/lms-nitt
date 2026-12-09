FROM node:22-alpine AS builder
RUN apk add --no-cache openssl python3 make g++
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma/
RUN npm ci
RUN npx prisma generate
COPY tsconfig*.json ./
COPY src ./src/
RUN npm run build && npm prune --omit=dev --omit=peer --omit=optional --ignore-scripts
RUN test -x node_modules/.bin/prisma && test -f dist/bootstrap/prisma/bootstrap.js && \
    test ! -d node_modules/typescript && test ! -d node_modules/vitest && test ! -d node_modules/supertest && \
    test -z "$(find node_modules -path '*/@types/*/package.json' -print -quit)"

FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/prisma/schema.prisma ./prisma/schema.prisma
COPY --from=builder /app/prisma/migrations ./prisma/migrations
COPY --from=builder /app/dist ./dist
RUN mkdir -p /app/storage/materials && chown -R node:node /app/storage
USER node
EXPOSE 4000
CMD ["npm", "start"]
