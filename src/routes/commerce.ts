import type { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const productSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[a-z0-9_-]+$/),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(2000).optional(),
  category: z.string().trim().min(2).max(60),
  basePriceMinor: z.string().regex(/^\\d+$/),
  currency: z.string().trim().length(3).default('USD'),
  isPublished: z.boolean().default(false)
});
const planSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[a-z0-9_-]+$/),
  name: z.string().trim().min(2).max(100),
  durationDays: z.number().int().positive().max(3650),
  priceMinor: z.string().regex(/^\\d+$/),
  currency: z.string().trim().length(3).default('USD'),
  features: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
  isActive: z.boolean().default(true)
});
const orderStatusSchema = z.enum(['IN_REVIEW','APPROVED','IN_PROGRESS','COMPLETED','REJECTED','CANCELLED']);

const adminCommerceRoutes: FastifyPluginAsync = async app => {
  app.get('/products', { preHandler: app.authenticate }, async (request, reply) => {
    if (!['OWNER','ADMIN'].includes(request.authUser!.role)) return reply.code(403).send({ error: 'FORBIDDEN' });
    const products = await app.prisma.product.findMany({ include: { plans: true }, orderBy: { createdAt: 'desc' } });
    return { products: products.map(p => ({ ...p, basePriceMinor: p.basePriceMinor.toString(), plans: p.plans.map(x => ({ ...x, priceMinor: x.priceMinor.toString() })) })) };
  });

  app.post('/products', { preHandler: app.authenticate }, async (request, reply) => {
    if (!['OWNER','ADMIN'].includes(request.authUser!.role)) return reply.code(403).send({ error: 'FORBIDDEN' });
    const parsed = productSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST', details: parsed.error.flatten() });
    try {
      const p = await app.prisma.product.create({ data: { ...parsed.data, basePriceMinor: BigInt(parsed.data.basePriceMinor) } });
      await app.prisma.auditLog.create({ data: { actorId: request.authUser!.sub, action: 'SETTINGS_UPDATED', entityType: 'Product', entityId: p.id, metadata: { operation: 'created', code: p.code } } });
      return reply.code(201).send({ product: { ...p, basePriceMinor: p.basePriceMinor.toString() } });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') return reply.code(409).send({ error: 'PRODUCT_CODE_EXISTS' });
      throw error;
    }
  });

  app.patch('/products/:productId', { preHandler: app.authenticate }, async (request, reply) => {
    if (!['OWNER','ADMIN'].includes(request.authUser!.role)) return reply.code(403).send({ error: 'FORBIDDEN' });
    const params = z.object({ productId: z.string().cuid() }).safeParse(request.params);
    const body = z.object({ name: z.string().trim().min(2).max(100).optional(), description: z.string().trim().max(2000).nullable().optional(), category: z.string().trim().min(2).max(60).optional(), basePriceMinor: z.string().regex(/^\\d+$/).optional(), currency: z.string().length(3).optional(), isPublished: z.boolean().optional() }).strict().safeParse(request.body);
    if (!params.success || !body.success || Object.keys(body.data).length === 0) return reply.code(400).send({ error: 'INVALID_REQUEST' });
    const { basePriceMinor, ...productFields } = body.data;
    const data = { ...productFields, ...(basePriceMinor !== undefined ? { basePriceMinor: BigInt(basePriceMinor) } : {}) };
    const p = await app.prisma.product.update({ where: { id: params.data.productId }, data });
    await app.prisma.auditLog.create({ data: { actorId: request.authUser!.sub, action: 'SETTINGS_UPDATED', entityType: 'Product', entityId: p.id, metadata: { operation: 'updated' } } });
    return { product: { ...p, basePriceMinor: p.basePriceMinor.toString() } };
  });

  app.post('/products/:productId/plans', { preHandler: app.authenticate }, async (request, reply) => {
    if (!['OWNER','ADMIN'].includes(request.authUser!.role)) return reply.code(403).send({ error: 'FORBIDDEN' });
    const params = z.object({ productId: z.string().cuid() }).safeParse(request.params);
    const parsed = planSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST', details: parsed.success ? undefined : parsed.error.flatten() });
    const product = await app.prisma.product.findUnique({ where: { id: params.data.productId }, select: { id: true } });
    if (!product) return reply.code(404).send({ error: 'PRODUCT_NOT_FOUND' });
    try {
      const plan = await app.prisma.plan.create({ data: { ...parsed.data, priceMinor: BigInt(parsed.data.priceMinor), productId: product.id } });
      await app.prisma.auditLog.create({ data: { actorId: request.authUser!.sub, action: 'SETTINGS_UPDATED', entityType: 'Plan', entityId: plan.id, metadata: { operation: 'created', productId: product.id } } });
      return reply.code(201).send({ plan: { ...plan, priceMinor: plan.priceMinor.toString() } });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') return reply.code(409).send({ error: 'PLAN_CODE_EXISTS' });
      throw error;
    }
  });

  app.get('/orders', { preHandler: app.authenticate }, async (request, reply) => {
    if (!['OWNER','ADMIN'].includes(request.authUser!.role)) return reply.code(403).send({ error: 'FORBIDDEN' });
    const orders = await app.prisma.order.findMany({ include: { customer: { select: { id: true, telegramId: true, username: true, firstName: true } }, product: { select: { id: true, code: true, name: true } }, plan: { select: { id: true, code: true, name: true, durationDays: true } }, payments: true }, orderBy: { createdAt: 'desc' }, take: 200 });
    return { orders: orders.map(o => ({ ...o, amountMinor: o.amountMinor.toString(), payments: o.payments.map(p => ({ ...p, expectedAmount: p.expectedAmount.toString(), receivedAmount: p.receivedAmount?.toString() ?? null })) })) };
  });

  app.patch('/orders/:orderId/status', { preHandler: app.authenticate }, async (request, reply) => {
    if (!['OWNER','ADMIN'].includes(request.authUser!.role)) return reply.code(403).send({ error: 'FORBIDDEN' });
    const params = z.object({ orderId: z.string().cuid() }).safeParse(request.params);
    const body = z.object({ status: orderStatusSchema, internalNotes: z.string().trim().max(3000).optional() }).safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: 'INVALID_REQUEST' });
    const order = await app.prisma.order.update({ where: { id: params.data.orderId }, data: { status: body.data.status, ...(body.data.internalNotes !== undefined ? { internalNotes: body.data.internalNotes } : {}) }, select: { id: true, publicCode: true, status: true, internalNotes: true, updatedAt: true } });
    await app.prisma.auditLog.create({ data: { actorId: request.authUser!.sub, action: 'SETTINGS_UPDATED', entityType: 'Order', entityId: order.id, metadata: { status: order.status } } });
    return { order };
  });
};

export default adminCommerceRoutes;

export const customerOrderRoutes: FastifyPluginAsync = async app => {
  app.post('/', { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = z.object({ planId: z.string().cuid(), description: z.string().trim().max(2000).optional() }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST', details: parsed.error.flatten() });
    const plan = await app.prisma.plan.findFirst({ where: { id: parsed.data.planId, isActive: true, product: { isPublished: true } }, include: { product: true } });
    if (!plan) return reply.code(404).send({ error: 'PLAN_NOT_AVAILABLE' });
    const order = await app.prisma.order.create({ data: { publicCode: 'BF-' + randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase(), customerId: request.authUser!.sub, productId: plan.productId, planId: plan.id, amountMinor: plan.priceMinor, currency: plan.currency, description: parsed.data.description, status: 'PENDING_PAYMENT' }, select: { id: true, publicCode: true, status: true, amountMinor: true, currency: true, createdAt: true, product: { select: { name: true } }, plan: { select: { name: true, durationDays: true } } } });
    return reply.code(201).send({ order: { ...order, amountMinor: order.amountMinor.toString() } });
  });

  app.get('/', { preHandler: app.authenticate }, async request => {
    const orders = await app.prisma.order.findMany({ where: { customerId: request.authUser!.sub }, include: { product: { select: { name: true } }, plan: { select: { name: true, durationDays: true } }, payments: { select: { id: true, status: true, asset: true, network: true, expectedAmount: true, expiresAt: true, confirmedAt: true } } }, orderBy: { createdAt: 'desc' }, take: 100 });
    return { orders: orders.map(o => ({ ...o, amountMinor: o.amountMinor.toString(), payments: o.payments.map(p => ({ ...p, expectedAmount: p.expectedAmount.toString() })) })) };
  });
};
