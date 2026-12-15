FROM node:24-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:24-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/migrations ./migrations

# Create uploads directory for PDF schedule management
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads

EXPOSE 3001
USER node

CMD ["node", "dist/main.js"]

