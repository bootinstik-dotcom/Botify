import type { FastifyPluginAsync } from 'fastify';

const catalogRoutes: FastifyPluginAsync = async app => {
  app.get('/', { preHandler: app.authenticate }, async () => {
    const products = await app.prisma.product.findMany({
      where: { isPublished: true },
      include: { plans: { where: { isActive: true }, orderBy: { priceMinor: 'asc' } } },
      orderBy: { createdAt: 'desc' }
    });
    return { products: products.map(p => ({
      id: p.id, code: p.code, name: p.name, description: p.description,
      category: p.category, currency: p.currency, basePriceMinor: p.basePriceMinor.toString(),
      plans: p.plans.map(plan => ({
        id: plan.id, code: plan.code, name: plan.name, durationDays: plan.durationDays,
        priceMinor: plan.priceMinor.toString(), currency: plan.currency, features: plan.features
      }))
    })) };
  });
};

export default catalogRoutes;
