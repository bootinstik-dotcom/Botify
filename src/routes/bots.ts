import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { encryptSecret } from '../lib/crypto.js';

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  token: z.string().trim().min(30).max(160),
  customerId: z.string().cuid().optional()
});

const safeSelect = {
  id: true, ownerId: true, name: true, username: true, telegramBotId: true,
  productCode: true, status: true, runtime: true, lastHeartbeat: true,
  lastError: true, createdAt: true, updatedAt: true
} as const;

const isPrivileged = (role: string) => role === 'OWNER' || role === 'ADMIN';

const botRoutes: FastifyPluginAsync = async app => {
  app.get('/', { preHandler: app.authenticate }, async request => {
    const actor = request.authUser!;
    const where = isPrivileged(actor.role) ? {} : { ownerId: actor.sub };
    const bots = await app.prisma.bot.findMany({
      where,
      select: safeSelect,
      orderBy: { createdAt: 'desc' },
      take: 100
    });
    return { bots };
  });

  app.post('/', { preHandler: app.authenticate }, async (request, reply) => {
    const actor = request.authUser!;
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST', details: parsed.error.flatten() });

    const privileged = isPrivileged(actor.role);
    if (parsed.data.customerId && !privileged) {
      return reply.code(403).send({ error: 'CANNOT_ASSIGN_BOT_TO_ANOTHER_CUSTOMER' });
    }
    const ownerId = privileged ? (parsed.data.customerId ?? actor.sub) : actor.sub;
    const owner = await app.prisma.user.findUnique({ where: { id: ownerId }, select: { id: true, status: true } });
    if (!owner || owner.status !== 'ACTIVE') return reply.code(404).send({ error: 'CUSTOMER_NOT_FOUND_OR_INACTIVE' });

    // Validate ownership of the supplied bot token with Telegram before storing it.
    // Never log the token or include it in any response.
    let telegramBot: { id: number; username?: string; first_name?: string };
    try {
      const response = await fetch(`https://api.telegram.org/bot${parsed.data.token}/getMe`, { signal: AbortSignal.timeout(8000) });
      const payload = await response.json() as { ok?: boolean; result?: { id: number; username?: string; first_name?: string } };
      if (!response.ok || !payload.ok || !payload.result?.id) {
        return reply.code(422).send({ error: 'TELEGRAM_TOKEN_INVALID' });
      }
      telegramBot = payload.result;
    } catch {
      return reply.code(502).send({ error: 'TELEGRAM_VALIDATION_UNAVAILABLE' });
    }

    const encrypted = encryptSecret(parsed.data.token);
    const bot = await app.prisma.bot.create({
      data: {
        ownerId,
        name: parsed.data.name,
        username: telegramBot.username,
        telegramBotId: String(telegramBot.id),
        encryptedToken: encrypted.ciphertext,
        tokenKeyVersion: encrypted.keyVersion,
        status: 'DRAFT'
      },
      select: safeSelect
    });

    await app.prisma.auditLog.create({
      data: {
        actorId: actor.sub,
        action: 'BOT_CREATED',
        entityType: 'Bot',
        entityId: bot.id,
        metadata: { ownerId, telegramBotId: bot.telegramBotId }
      }
    });
    return reply.code(201).send({ bot });
  });

  app.get('/:botId', { preHandler: app.authenticate }, async (request, reply) => {
    const actor = request.authUser!;
    const params = z.object({ botId: z.string().cuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: 'INVALID_BOT_ID' });
    const bot = await app.prisma.bot.findUnique({ where: { id: params.data.botId }, select: safeSelect });
    if (!bot) return reply.code(404).send({ error: 'BOT_NOT_FOUND' });
    if (!isPrivileged(actor.role) && bot.ownerId !== actor.sub) return reply.code(404).send({ error: 'BOT_NOT_FOUND' });
    return { bot };
  });
};

export default botRoutes;
