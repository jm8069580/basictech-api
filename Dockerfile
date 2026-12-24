# --- deps (build) ---
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: el postinstall (prisma generate) necesita prisma/,
# que se copia despues; se genera explicitamente mas abajo.
RUN npm ci --ignore-scripts

# --- build ---
FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build

# --- prod deps (solo runtime + cliente Prisma generado) ---
FROM node:22-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY prisma ./prisma
COPY prisma.config.ts ./prisma.config.ts
RUN npx prisma generate

# --- runtime ---
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S app && adduser -S app -G app

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=prod-deps /app/prisma ./prisma
COPY --from=prod-deps /app/prisma.config.ts ./prisma.config.ts
COPY --from=build /app/package.json ./package.json

USER app
EXPOSE 3001
# Aplica migraciones y arranca la API. Requiere DATABASE_URL en el entorno.
# Si existe DIRECT_URL (Neon: conexión directa sin pooler), las migraciones
# usan esa URL; el runtime sigue usando DATABASE_URL (pooled).
CMD ["sh", "-c", "DATABASE_URL=\"${DIRECT_URL:-$DATABASE_URL}\" npx prisma migrate deploy && node dist/main"]
