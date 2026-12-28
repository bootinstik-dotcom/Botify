# BOTIFY Telegram Serverless Runtime

## Runtime model

BOTIFY uses Telegram webhooks as the event-driven entry point. Telegram sends each update to an HTTPS endpoint; the API validates the per-bot webhook secret, loads the encrypted bot token, performs the configured handler, records a heartbeat, and returns quickly. There is no long-running `getUpdates` polling loop.

## Current implementation scope

- Each registered bot has its own webhook URL: `/telegram/bots/:botId/webhook`.
- Each bot gets a deterministic, private webhook secret derived from `SESSION_SECRET` and its database ID. The secret is never returned by the API or stored in plaintext.
- Bot tokens remain AES-256-GCM encrypted in PostgreSQL.
- Owners can deploy or stop only their own bots; OWNER/ADMIN can manage any bot.
- Deployment metadata and audit events are written to PostgreSQL.
- The initial handler supports `/start`, `/help`, `/ping`, and a basic echo response for ordinary text messages; it updates the bot heartbeat.

This is a basic managed bot runtime, not arbitrary source-code hosting. It does not execute customer-uploaded Node/Python projects, install customer dependencies, or provide per-bot isolated filesystems. It currently provides built-in commands and echo behavior, not a visual bot-flow builder. Those capabilities require a separate sandbox/worker design and resource limits.

## API

All management endpoints require the BOTIFY session bearer token.

- `POST /v1/bots/:botId/runtime/deploy` — configure Telegram's webhook for this bot and mark its runtime active. If another webhook URL is already assigned, the endpoint returns `409 BOT_WEBHOOK_ALREADY_ASSIGNED`; only retry with `confirmWebhookTakeover: true` after intentionally approving the cutover.
- `POST /v1/bots/:botId/runtime/stop` — remove the bot's webhook and mark it stopped.
- Telegram calls `POST /telegram/bots/:botId/webhook` with the secret header.

## Safe migration rules

1. Do not revoke a bot token just because the runtime is moving. The same token identifies the same Telegram bot; revoking it invalidates every integration using it.
2. A Telegram bot token has one active webhook URL. Calling `setWebhook` changes the URL and may interrupt the currently hosted instance. Stop or migrate the old runtime deliberately before deploying the new one.
3. Do not run `getUpdates` polling and webhook delivery at the same time for one bot. `getWebhookInfo` cannot reveal whether another process is polling, so stop the old polling process before deployment.
4. The platform's own BOTIFY bot uses `TELEGRAM_BOT_TOKEN`, which is separate from customer bot tokens stored in the Bot table.
5. `TELEGRAM_WEBHOOK_AUTOREGISTER=false` is the safe default. Keep it false while the current BOTIFY bot is hosted elsewhere. Set it to true only during a planned cutover when this API should own the master bot webhook.
6. Keep `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, and all Telegram bot tokens in the hosting provider's secret manager. Never commit real values.

## Cutover checklist

- Confirm the new API is deployed and `/health` reports the database connected.
- Confirm the correct bot token is stored and validated with Telegram `getMe`.
- Confirm the public URL is HTTPS and points to this API.
- For a customer bot, explicitly call its runtime deploy endpoint after the owner accepts that its existing webhook will be replaced.
- For the master BOTIFY bot, enable `TELEGRAM_WEBHOOK_AUTOREGISTER` only after deciding to move its webhook to this service.
- Send `/start` and `/help`, then confirm `lastHeartbeat` advances.

## Important serverless limitation

The HTTP handler is suitable for short webhook invocations, but this code currently sends the response synchronously and does not yet include a durable queue, retry worker, idempotency ledger, or customer-code sandbox. Add those before supporting high-volume or arbitrary user-defined bots.
