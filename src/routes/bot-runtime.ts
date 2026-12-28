import type { FastifyPluginAsync, FastifyInstance } from 'fastify';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { decryptSecret } from '../lib/crypto.js';
import { env } from '../lib/env.js';

const safeBotSelect = {
  id: true, ownerId: true, name: true, username: true, telegramBotId: true,
  status: true, runtime: true, lastHeartbeat: true, lastError: true,
  createdAt: true, updatedAt: true
} as const;

const privileged = (role: string) => role === 'OWNER' || role === 'ADMIN';

function webhookSecret(botId: string) {
  // Stable per-bot secret; never store or expose it in the database/API.
  return createHmac('sha256', env.SESSION_SECRET).update(`botify-telegram-webhook:${botId}`).digest('hex');
}

async function telegramCall<T>(token: string, method: string, payload: Record<string, unknown>): Promise<T> {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000)
  });
  const result = await response.json() as { ok?: boolean; result?: T; description?: string };
  if (!response.ok || !result.ok) throw new Error(result.description ?? `Telegram API ${method} failed`);
  return result.result as T;
}

async function ownedBot(app: FastifyInstance, botId: string, actor: { sub: string; role: string }) {
  const bot = await app.prisma.bot.findUnique({
    where: { id: botId },
    select: { ...safeBotSelect, encryptedToken: true, tokenKeyVersion: true }
  });
  if (!bot || (!privileged(actor.role) && bot.ownerId !== actor.sub)) return null;
  return bot;
}

export const botRuntimeManagementRoutes: FastifyPluginAsync = async app => {
  app.post('/:botId/runtime/deploy', { preHandler: app.authenticate }, async (request, reply) => {
    const params = z.object({ botId: z.string().cuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: 'INVALID_BOT_ID' });
    const actor = request.authUser!;
    const bot = await ownedBot(app, params.data.botId, actor);
    if (!bot) return reply.code(404).send({ error: 'BOT_NOT_FOUND' });
    if (bot.status === 'SUSPENDED') return reply.code(409).send({ error: 'BOT_SUSPENDED' });

    const confirmation = z.object({ confirmWebhookTakeover: z.boolean().default(false) }).safeParse(request.body ?? {});
    if (!confirmation.success) return reply.code(400).send({ error: 'INVALID_REQUEST' });

    let token: string;
    try {
      token = decryptSecret(bot.encryptedToken, bot.tokenKeyVersion);
      const hookUrl = new URL(`/telegram/bots/${bot.id}/webhook`, env.PUBLIC_APP_URL).toString();
      const webhookInfo = await telegramCall<{ url?: string }>(token, 'getWebhookInfo', {});
      if (webhookInfo.url && webhookInfo.url !== hookUrl && !confirmation.data.confirmWebhookTakeover) {
        let existingWebhookHost = 'unknown';
        try { existingWebhookHost = new URL(webhookInfo.url).host; } catch { /* omit malformed URL details */ }
        return reply.code(409).send({ error: 'BOT_WEBHOOK_ALREADY_ASSIGNED', existingWebhookHost, requiresConfirmation: true });
      }
      await telegramCall(token, 'setWebhook', {
        url: hookUrl,
        secret_token: webhookSecret(bot.id),
        allowed_updates: ['message'],
        drop_pending_updates: false
      });
      const now = new Date();
      const updated = await app.prisma.bot.update({
        where: { id: bot.id },
        data: { status: 'ACTIVE', runtime: 'TELEGRAM_SERVERLESS', lastError: null },
        select: safeBotSelect
      });
      await app.prisma.deployment.create({
        data: {
          botId: bot.id,
          runtime: 'TELEGRAM_SERVERLESS',
          externalAppId: `telegram-webhook:${bot.id}`,
          status: 'ACTIVE',
          version: 'webhook-v1',
          startedAt: now,
          finishedAt: now
        }
      });
      await app.prisma.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'DEPLOYMENT_REQUESTED',
          entityType: 'Bot',
          entityId: bot.id,
          metadata: { runtime: 'TELEGRAM_SERVERLESS', action: 'deploy' }
        }
      });
      return { ok: true, bot: updated, runtime: 'TELEGRAM_SERVERLESS', webhookConfigured: true };
    } catch (error) {
      request.log.error({ err: error, botId: bot.id }, 'Bot serverless deployment failed');
      const message = error instanceof Error ? error.message : 'TELEGRAM_DEPLOY_FAILED';
      await app.prisma.bot.update({ where: { id: bot.id }, data: { lastError: 'TELEGRAM_WEBHOOK_SETUP_FAILED' } }).catch(() => undefined);
      return reply.code(502).send({ error: 'TELEGRAM_WEBHOOK_SETUP_FAILED', detail: message.slice(0, 180) });
    }
  });

  app.post('/:botId/runtime/stop', { preHandler: app.authenticate }, async (request, reply) => {
    const params = z.object({ botId: z.string().cuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: 'INVALID_BOT_ID' });
    const actor = request.authUser!;
    const bot = await ownedBot(app, params.data.botId, actor);
    if (!bot) return reply.code(404).send({ error: 'BOT_NOT_FOUND' });

    try {
      const token = decryptSecret(bot.encryptedToken, bot.tokenKeyVersion);
      await telegramCall(token, 'deleteWebhook', { drop_pending_updates: false });
      const updated = await app.prisma.bot.update({
        where: { id: bot.id },
        data: { status: 'STOPPED', lastError: null },
        select: safeBotSelect
      });
      await app.prisma.deployment.create({
        data: { botId: bot.id, runtime: bot.runtime ?? 'TELEGRAM_SERVERLESS', status: 'STOPPED', finishedAt: new Date() }
      });
      await app.prisma.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'BOT_UPDATED',
          entityType: 'Bot',
          entityId: bot.id,
          metadata: { action: 'stop', runtime: bot.runtime ?? 'TELEGRAM_SERVERLESS' }
        }
      });
      return { ok: true, bot: updated, webhookRemoved: true };
    } catch (error) {
      request.log.error({ err: error, botId: bot.id }, 'Bot serverless stop failed');
      return reply.code(502).send({ error: 'TELEGRAM_WEBHOOK_STOP_FAILED' });
    }
  });
};

type IncomingUpdate = {
  update_id?: number;
  message?: {
    text?: string;
    chat?: { id: number | string };
    from?: { first_name?: string; username?: string };
  };
};

export const botRuntimeWebhookRoutes: FastifyPluginAsync = async app => {
  app.post('/bots/:botId/webhook', async (request, reply) => {
    const params = z.object({ botId: z.string().cuid() }).safeParse(request.params);
    if (!params.success) return reply.code(404).send({ ok: true });

    const bot = await app.prisma.bot.findUnique({
      where: { id: params.data.botId },
      select: { id: true, name: true, status: true, encryptedToken: true, tokenKeyVersion: true }
    });
    if (!bot || bot.status !== 'ACTIVE') return reply.code(200).send({ ok: true });

    const supplied = request.headers['x-telegram-bot-api-secret-token'];
    const expected = webhookSecret(bot.id);
    if (typeof supplied !== 'string' || supplied.length !== expected.length ||
        !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
      return reply.code(401).send({ error: 'UNAUTHORIZED_WEBHOOK' });
    }

    const update = request.body as IncomingUpdate;
    const message = update?.message;
    if (!message?.chat?.id || typeof message.text !== 'string') {
      await app.prisma.bot.update({ where: { id: bot.id }, data: { lastHeartbeat: new Date() } }).catch(() => undefined);
      return reply.code(200).send({ ok: true });
    }

    const command = message.text.trim().split(/\s+/, 1)[0]?.split('@')[0]?.toLowerCase();
    try {
      const token = decryptSecret(bot.encryptedToken, bot.tokenKeyVersion);
      let text: string | null = null;
      if (command === '/start') {
        const firstName = message.from?.first_name?.trim() || 'دوست عزیز';
        text = `سلام ${firstName} 👋\nربات شما با زیرساخت Serverless در BOTIFY فعاله.\n\nبرای راهنمایی /help رو بفرست.`;
      } else if (command === '/help') {
        text = `راهنمای ${bot.name}\n/start — شروع\n/help — راهنما\n/ping — بررسی وضعیت`;
      } else if (command === '/ping') {
        text = 'ربات فعاله و به زیرساخت Serverless متصله. 🟢';
      } else if (message.text.trim()) {
        text = `پیامت دریافت شد: ${message.text.trim().slice(0, 3000)}`;
      }
      if (text) await telegramCall(token, 'sendMessage', { chat_id: message.chat.id, text });
      await app.prisma.bot.update({
        where: { id: bot.id },
        data: { lastHeartbeat: new Date(), lastError: null }
      });
    } catch (error) {
      request.log.error({ err: error, botId: bot.id, updateId: update?.update_id }, 'Serverless bot update failed');
      await app.prisma.bot.update({
        where: { id: bot.id },
        data: { lastHeartbeat: new Date(), lastError: 'UPDATE_HANDLER_FAILED' }
      }).catch(() => undefined);
    }
    return reply.code(200).send({ ok: true });
  });
};
