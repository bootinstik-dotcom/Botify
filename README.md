# BOTIFY — Telegram Mini App + API

Central API/database foundation for the BOTIFY Telegram Mini App. Customer and owner interfaces are intended to use this same backend; access is controlled by server-side roles.

## Current implementation
- Responsive Persian/RTL Telegram Mini App served from the same Altare origin (`/`).
- Telegram WebApp `initData` login, short-lived bearer session, customer dashboard, bot registration, catalog and customer orders.
- Owner/admin views for orders, products and customers.
- Gemini AI chat endpoint and Mini App assistant (server-side API key; never exposed to the browser).
- Altare infrastructure controls for listing apps, reading logs, deploying and start/stop/restart operations (admin-only).
- `/health` performs a real PostgreSQL query and returns HTTP 503 when Neon is unreachable.

## Included
- PostgreSQL + Prisma data model for users, products, plans, bots, orders, crypto payments, subscriptions, hosting accounts, deployments, notes and audit logs.
- Fastify + TypeScript API bootstrap.
- Telegram Mini App initData signature and age validation.
- Short-lived HMAC-signed bearer sessions and a protected /v1/me profile endpoint.
- AES-256-GCM secret encryption helper for bot/provider credentials.
- Basic health endpoint and initial Telegram sign-in route.

## Important status
This is a starter foundation, not a production-ready hosting control plane. Sessions are short-lived HMAC-signed bearer tokens; refresh-token rotation, logout/revocation, rate limits, CSRF/origin hardening and complete role/ownership guards are still required before public production use. The encryption key is a single environment key for local development; production should use a managed KMS and key rotation.

Altare controls are available when an Altare team API token and tenant ID are configured. Customer bot tokens can be registered securely, but automatic deployment and per-customer bot runtime orchestration are still not complete. Telegram Serverless/VPS adapters and blockchain payment verification are not connected yet. Payment records are designed to store verified chain observations; a client screenshot or client-side success must never mark a payment as paid.

## Requirements
- Node.js 22+
- PostgreSQL 15+

## Run locally
1. Copy .env.example to .env and set real values.
2. Create a PostgreSQL database and set DATABASE_URL.
3. Install dependencies: npm install
4. Generate Prisma client: npm run db:generate
5. Create initial migration: npm run db:migrate
6. Start development server: npm run dev

Health check: GET /health
Telegram sign-in: POST /v1/auth/telegram with { "initData": "<Telegram.WebApp.initData>" }. Use the returned bearer token for GET /v1/me in the Authorization header.

## Core design decisions
- Telegram numeric user IDs are stored as strings to avoid integer portability issues.
- Monetary values in fiat use integer minor units (BigInt); token amounts use high-precision Decimal.
- GRAM is modeled as an asset label only. Before enabling deposits, the exact token contract, chain/network and trusted verification source must be configured and independently verified. Do not assume GRAM means TON.
- Bot tokens and provider API keys are encrypted at rest; never return them from API endpoints or write them to logs.
- Expired subscriptions suspend service; bot data is not deleted automatically.
- Customers must only access bots and orders they own. Owner/admin privileges must be enforced in backend guards, never by hiding UI elements.

## Catalog, plans and orders API

- `GET /v1/catalog` — published products with active plans for signed-in customers.
- `POST /v1/orders` — create an order from an active plan; the server calculates the price.
- `GET /v1/orders` — list the signed-in customer's own orders.
- `GET /v1/admin/products` — OWNER/ADMIN product and plan listing.
- `POST /v1/admin/products` — create a product.
- `PATCH /v1/admin/products/:productId` — update product fields and publish/unpublish.
- `POST /v1/admin/products/:productId/plans` — create a plan for a product.
- `GET /v1/admin/orders` — list recent orders across customers.
- `PATCH /v1/admin/orders/:orderId/status` — update operational order status and internal notes. Payment confirmation remains separate and cannot be performed through this endpoint.

All prices are sent as integer minor-unit strings; the API never trusts a customer-supplied price. OWNER bootstrap: set `OWNER_TELEGRAM_IDS=858897695` in the backend environment (the `.env.example` contains this initial value for setup guidance).

## Integration environment variables

- `GEMINI_API_KEY` — server-side Google AI Studio key for Gemini assistant.
- `GEMINI_MODEL` — defaults to `gemini-3.8-flash`.
- `ALTARE_API_TOKEN` — used when provided by the hosting integration. BOTIFY also accepts `BOTIFY_ALTARE_TOKEN` as a custom secret if a token must be supplied manually. Required scopes: `servers:view`, `servers:power`, and `servers:console`.
- The Altare team ID is resolved automatically from `GET /api/api-tokens/self`; no tenant ID variable is needed.

Never put these keys in Mini App JavaScript or commit them to GitHub. Configure custom secrets in Altare → Deployments → Settings → Variables. Do not create `ALTARE_TENANT_ID`; the team ID is fetched from the token.

## New endpoints

- `GET /v1/ai/status` and `POST /v1/ai/chat` — authenticated Gemini assistant.
- `GET /v1/admin/platform/status` and `/servers` — OWNER/ADMIN infrastructure overview.
- `POST /v1/admin/platform/servers/:serverId/power` — start, stop, restart.
- `POST /v1/admin/platform/servers/:serverId/deploy` — deploy latest `main` commit.
- `GET /v1/admin/platform/servers/:serverId/logs` — read recent logs.

## Next implementation milestones
1. Signed session cookies or short-lived access/refresh tokens and authentication middleware.
2. Role + resource ownership guards and rate limiting.
3. Customer/owner CRUD endpoints and safe bot-token registration/rotation.
4. Product/plan/order/subscription services.
5. Payment intent creation and on-chain verifier adapter.
6. Runtime adapters for Telegram Serverless, Altare accounts and VPS; deployment queue and monitoring worker.


## Initial API endpoints

All protected endpoints require `Authorization: Bearer <session-token>`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Service health |
| POST | `/v1/auth/telegram` | Validate Mini App initData and create a short-lived session |
| GET | `/v1/me` | Current signed-in user |
| GET | `/v1/bots` | List the caller's bots; OWNER/ADMIN can list all |
| POST | `/v1/bots` | Register a bot after Telegram getMe validation; token encrypted before storage |
| GET | `/v1/bots/:botId` | Read a bot the caller owns; OWNER/ADMIN can read any |
| GET | `/v1/admin/customers` | OWNER/ADMIN customer search and list |
| POST | `/v1/admin/customers` | OWNER/ADMIN manually register an existing customer by Telegram ID |

Bot registration accepts `{ "name": "...", "token": "..." }`. OWNER/ADMIN may additionally provide `customerId` to assign the bot to an existing customer. Raw bot tokens are never returned by these endpoints.

Admin customer search accepts `?q=...` and `?take=...`. Manual customer registration creates a CUSTOMER account; it does not claim or authenticate that Telegram account. The customer must still sign in through Telegram Mini App.

These endpoints are an early foundation. Add request rate limiting, session revocation/refresh, stronger audit coverage, and integration tests before public launch. No bot process is started or stopped by these API routes yet.
\n\n## Telegram Serverless cutover (in progress)

The repository now includes an official Telegram Serverless project:
- `tgcloud.jsonc` serves the existing `public/` Mini App from Telegram's static hosting.
- `tgcloud/handlers/message.js` handles the master BOTIFY bot's `/start`, `/help`, and `/ping` updates.
- `tgcloud/endpoints/getProfile.js` and `gateway.js` use Telegram-verified `ctx.initData.user`; the Mini App calls them through `Telegram.WebApp.Serverless.call`, so this path does not use a custom initData HMAC login or bearer session.
- The first SQLite schema stores BOTIFY user profiles and customer bot metadata.
- `.github/workflows/tgcloud.yml` deploys the Mini App and modules when `TGCLOUD_TOKEN` is configured as a GitHub Actions secret.

**Migration is not feature-complete yet.** The Mini App shell/profile and initial bot listing are wired to Telegram Serverless. Bot-token registration, Altare customer-bot provisioning, AI chat, catalog/orders, and admin operations still need their Serverless gateway implementations. Do not remove the existing Altare integration or the Neon database during this transition. Customer bot hosting remains intended for Altare; only the BOTIFY master bot and Mini App move to Telegram Serverless.

### First deployment

1. Enable **Serverless** for the master BOTIFY bot in @BotFather.
2. Open **Serverless → CLI Access → Access token** and add that token to GitHub repository **Settings → Secrets and variables → Actions** as `TGCLOUD_TOKEN`. This is not the normal BotFather bot token; never commit or paste it into source files.
3. Pushes to `main` trigger the workflow. The deploy prints the Mini App URL in its logs; set that exact URL as the BOTIFY Main Mini App URL in @BotFather.
4. Verify `/start`, open the Mini App from the bot, and confirm the profile loads.

## Telegram Serverless runtime\n\nSee [docs/serverless-runtime.md](docs/serverless-runtime.md) for runtime behavior, endpoints, and safe migration rules. The master BOTIFY bot webhook is deliberately not changed automatically on startup: keep `TELEGRAM_WEBHOOK_AUTOREGISTER=false` while it is hosted elsewhere. Customer bots use their own stored tokens and per-bot webhook URLs. Never revoke a token merely to move hosting; plan the webhook/polling cutover instead.\n