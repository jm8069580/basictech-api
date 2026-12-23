# basictech-api

Backend **NestJS** e-commerce base/template. Diseñado para ser **reutilizable** como core de tiendas de distintos rubros (computación, moda, alimentos, etc.) sin empezar de 0.

> Ver [TEMPLATE.md](./TEMPLATE.md) para la guía de cómo derivar un nuevo cliente.

## Características

- **Auth JWT**: register, login, refresh, me (+ preferencias, descarga y eliminación de cuenta), forgot/reset/change-password. Guards `@Public()`, `@Roles()`, `@CurrentUser()`.
- **Products**: CRUD + filtros (categoría, marca, precio, sort, búsqueda) + paginación.
- **Catalog**: categories y brands.
- **Addresses**: CRUD del usuario autenticado.
- **Orders**: pedidos, detalle, crear, estado (admin), con **tax** e **impuestos**.
- **Checkout**: Stripe Checkout con moneda, país y envío **parametrizable**.
- **Webhook**: Stripe webhook que crea la orden al completar pago.
- **Upload**: imágenes a Cloudinary (folder configurable).
- **Admin**: dashboard + listado de pedidos + gestión de usuarios.
- **Coupons**: CRUD + validación (PERCENTAGE/FIXED, minSubtotal, maxDiscount, vencimiento, límite de uso).
- **Wishlist**: favoritos del usuario.
- **Reviews**: reseñas de productos con rating 1-5 + summary (promedio + distribución).
- **Email**: SMTP real con nodemailer (welcome, confirmación de pedido y reset de contraseña); bienvenida y confirmación respetan `emailNotifications`, el reset no. En desarrollo se captura en Mailpit (`docker-compose`, UI en :8025) sin enviar correo real.
- **StoreConfig**: configuración de tienda por `.env` + tabla `store_config` (runtime).
- **Seguridad (Fase 3)**: headers Helmet, CORS restringido por `CORS_ORIGINS`/`APP_URL`, rate limiting global (100 req/min) y en auth (10/min; 5/min en forgot/reset), contraseña fuerte (≥8, mayúscula, minúscula, dígito, máx. 72) al crear/cambiar contraseñas, DTOs con `forbidNonWhitelisted`, y `npm audit` de nivel high **bloqueante** en CI (0 altas/críticas; quedan moderadas de tooling dev).

## Requisitos

- Node.js 20+
- PostgreSQL

## Instalación

```bash
npm install

cp .env.example .env
# Editar DATABASE_URL, JWT_SECRET, APP_NAME, CURRENCY, etc.

# Iniciar DB (PostgreSQL :5490) y Mailpit (SMTP local :1025, UI :8025) con Docker
docker-compose up -d

# Sembrar datos iniciales
SEED_PROFILE=basictech npm run db:seed
```

Los emails de desarrollo se capturan en Mailpit (http://localhost:8025)
vía las variables `SMTP_*` del `.env` (ver `.env.example`); no se envía
correo real. El e2e `test/checkout-webhook.e2e-spec.ts` valida el flujo
webhook → orden → email contra Mailpit.

## Desarrollo

```bash
npm run start:dev  # http://localhost:3001
```

## Endpoints

| Método | Ruta | Descripción | Acceso |
|--------|------|-------------|--------|
| GET | `/config` | Config pública de la tienda | Público |
| POST | `/auth/register` | Registro | Público |
| POST | `/auth/login` | Login | Público |
| POST | `/auth/refresh` | Renovar token | Público |
| GET | `/auth/me` | Usuario actual (incluye preferencias) | Autenticado |
| PATCH | `/auth/me/preferences` | Actualizar preferencias del usuario | Autenticado |
| GET | `/auth/me/download` | Descargar datos propios (usuario, direcciones, pedidos) | Autenticado |
| DELETE | `/auth/me` | Eliminar cuenta y datos asociados | Autenticado |
| GET | `/products` | Listado con filtros y paginación | Público |
| POST | `/products` | Crear producto | ADMIN |
| GET | `/products/:id` | Detalle (por slug o id) | Público |
| PUT/DELETE | `/products/:id` | Actualizar/eliminar | ADMIN |
| GET/POST | `/categories` | Categorías | Público/ADMIN |
| GET/POST | `/brands` | Marcas | Público/ADMIN |
| GET/POST/PUT/DELETE | `/addresses` | Direcciones del usuario | Autenticado |
| GET/POST | `/orders` | Pedidos | Autenticado |
| GET/PUT | `/orders/:id` | Detalle (propia o ADMIN) / cambio de estado (ADMIN) | Autenticado/ADMIN |
| POST | `/checkout` | Sesión de Stripe | Autenticado |
| POST | `/webhook/stripe` | Webhook de Stripe | Público |
| POST/DELETE | `/upload` | Imágenes Cloudinary | ADMIN |
| GET | `/admin/dashboard` | Stats | ADMIN |
| GET | `/admin/orders` | Listado de pedidos | ADMIN |
| GET/POST | `/users` | Gestión de usuarios | ADMIN |
| GET/POST/PATCH/DELETE | `/coupons` | CRUD cupones | ADMIN |
| GET | `/coupons/validate` | Validar cupón | Público |
| GET/POST/DELETE | `/wishlist` | Wishlist del usuario | Autenticado |
| GET/POST/PATCH/DELETE | `/reviews/product/:productId` | Reseñas de productos (gestión: propia) | Público/Autenticado |
| GET | `/reviews/product/:productId/summary` | Promedio y distribución de reseñas | Público |

## Scripts

| Script | Descripción |
|--------|-------------|
| `npm run start:dev` | Servidor en modo watch |
| `npm run build` | Compila a `dist/` |
| `npm run lint` | ESLint con `--fix` |
| `npm run lint:check` | ESLint sin `--fix` (gate de CI) |
| `npm run format:check` | Verifica formato Prettier (gate de CI) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Tests unitarios (Jest) |
| `npm run test:cov` | Jest + cobertura de services con umbral ratchet |
| `npm run test:e2e` | Tests e2e |
| `npm run db:seed` | Seed (core + profile según `SEED_PROFILE`) |

## Calidad

- **CI** (`.github/workflows/ci.yml`): en cada push/PR a `master` — `format:check`,
  `lint:check`, `typecheck`, `test:cov` (umbral de cobertura sobre services) y `build`;
  job de seguridad **bloqueante** con `npm audit --audit-level=high` (desde la
  Fase 3, 14/12/2026: 0 vulnerabilidades altas/críticas).
- **Hooks locales** (husky + lint-staged): `pre-commit` formatea/lintea lo staged;
  `pre-push` corre lint + typecheck + tests.
- **E2E de API** (`npm run test:e2e`): 20 tests con flujo real contra la BD
  (docker :5490) — auth/config/catálogo y, desde la Fase 4 (14/12/2026), checkout →
  webhook firmado (válido/inválido/idempotente) → orden + stock + email en Mailpit;
  se ejecuta en local, aún no en CI (requiere servicio PostgreSQL).
- **Dependabot**: dependencias npm y actions, revisión semanal.
- El plan de calidad completo (criterios ISO/IEC 25010 medibles y fases) vive en el
  repo `ecommerce`, en `docs/PLAN-CALIDAD.md`.

## Producción

- Despliegue: frontend en Vercel, API Docker en Render, PostgreSQL en Neon (pooled + directa) y Cloudinary para imágenes. Guía completa de variables y pasos en [`../ecommerce/docs/DEPLOY.md`](../ecommerce/docs/DEPLOY.md).
- Plantilla local de variables para Render: `.env.render` (ignorada por git). El contenedor aplica migraciones al arrancar (`npx prisma migrate deploy` con `DIRECT_URL` si existe, o `DATABASE_URL`) y expone `GET /health`.
- `main.ts` confía en el primer salto del proxy (`trust proxy = 1`) para que el rate limiting use la IP real del cliente detrás de Render.

## Documentación

- [TEMPLATE.md](./TEMPLATE.md) — Guía para derivar un nuevo cliente.
- [CLAUDE.md](./CLAUDE.md) — Detalle de arquitectura y convenciones.
- Frontend y plan de calidad: [`../ecommerce/README.md`](../ecommerce/README.md), [`../ecommerce/docs/PRD.md`](../ecommerce/docs/PRD.md) y [`../ecommerce/docs/PAGES.md`](../ecommerce/docs/PAGES.md).
