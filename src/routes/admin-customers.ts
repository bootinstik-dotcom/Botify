import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

const createCustomerSchema = z.object({
  telegramId: z.string().regex(/^[1-9][0-9]{3,19}$/),
  username: z.string().trim().max(64).optional(),
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
  languageCode: z.string().trim().min(2).max(12).default('en')
});

const isPrivileged = (role: string) => role === 'OWNER' || role === 'ADMIN';

const customerRoutes: FastifyPluginAsync = async app => {
  app.addHook('preHandler', app.authenticate);

  app.addHook('preHandler', async (request, reply) => {
    if (!request.authUser || !isPrivileged(request.authUser.role)) {
      return reply.code(403).send({ error: 'FORBIDDEN' });
    }
  });

  app.get('/', async request => {
    const query = z.object({
      q: z.string().trim().max(100).optional(),
      take: z.coerce.number().int().min(1).max(100).default(50)
    }).parse(request.query);

    const search = query.q;
    const customers = await app.prisma.user.findMany({
      where: {
        role: 'CUSTOMER',
        ...(search ? {
          OR: [
            { telegramId: { contains: search } },
            { username: { contains: search, mode: 'insensitive' } },
            { firstName: { contains: search, mode: 'insensitive' } },
            { lastName: { contains: search, mode: 'insensitive' } }
          ]
        } : {})
      },
      select: {
        id: true, telegramId: true, username: true, firstName: true,
        lastName: true, languageCode: true, status: true, createdAt: true,
        _count: { select: { bots: true, orders: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: query.take
    });
    return { customers };
  });

  app.post('/', async (request, reply) => {
    const parsed = createCustomerSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST', details: parsed.error.flatten() });

    const existing = await app.prisma.user.findUnique({ where: { telegramId: parsed.data.telegramId }, select: { id: true } });
    if (existing) return reply.code(409).send({ error: 'TELEGRAM_ACCOUNT_ALREADY_EXISTS' });

    const customer = await app.prisma.user.create({
      data: { ...parsed.data, role: 'CUSTOMER' },
      select: {
        id: true, telegramId: true, username: true, firstName: true,
        lastName: true, languageCode: true, status: true, createdAt: true
      }
    });
    await app.prisma.auditLog.create({
      data: {
        actorId: request.authUser!.sub,
        action: 'USER_CREATED',
        entityType: 'User',
        entityId: customer.id,
        metadata: { source: 'admin_manual_entry' }
      }
    });
    return reply.code(201).send({ customer });
  });
};

export default customerRoutes;
