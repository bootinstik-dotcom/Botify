import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { validateTelegramInitData } from '../lib/telegram.js';
import { issueSession } from '../lib/session.js';
import { env } from '../lib/env.js';

const bodySchema = z.object({ initData: z.string().min(1).max(10_000) });
const ownerTelegramIds = new Set(env.OWNER_TELEGRAM_IDS.split(',').map(value => value.trim()).filter(Boolean));

const authRoutes: FastifyPluginAsync = async app => {
  app.post('/telegram', async (request, reply) => {
    const parsed = bodySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST' });

    let tgUser;
    try { tgUser = validateTelegramInitData(parsed.data.initData); }
    catch (error) {
      request.log.warn({ reason: error instanceof Error ? error.message : 'unknown' }, 'Telegram initData validation failed');
      return reply.code(401).send({ error: 'INVALID_TELEGRAM_AUTH' });
    }

    const user = await app.prisma.user.upsert({
      where: { telegramId: String(tgUser.id) },
      create: {
        telegramId: String(tgUser.id), username: tgUser.username,
        firstName: tgUser.first_name, lastName: tgUser.last_name,
        languageCode: tgUser.language_code ?? 'en',
        ...(ownerTelegramIds.has(String(tgUser.id)) ? { role: 'OWNER' as const } : {})
      },
      update: {
        username: tgUser.username, firstName: tgUser.first_name,
        lastName: tgUser.last_name, languageCode: tgUser.language_code ?? 'en',
        ...(ownerTelegramIds.has(String(tgUser.id)) ? { role: 'OWNER' as const } : {})
      },
      select: { id: true, telegramId: true, username: true, firstName: true, lastName: true, languageCode: true, role: true, status: true }
    });

    if (user.status !== 'ACTIVE') return reply.code(403).send({ error: 'ACCOUNT_NOT_ACTIVE' });
    await app.prisma.auditLog.create({ data: { actorId: user.id, action: 'LOGIN', entityType: 'User', entityId: user.id } });
    const session = issueSession({ id: user.id, role: user.role });
    return reply.send({ user, session: { token: session.token, tokenType: 'Bearer', expiresIn: session.expiresIn } });
  });
};

export default authRoutes;
