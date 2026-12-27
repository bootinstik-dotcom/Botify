import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { env, corsOrigins } from './lib/env.js';
import prismaPlugin from './plugins/prisma.js';
import authPlugin from './plugins/authenticate.js';
import authRoutes from './routes/auth.js';
import meRoutes from './routes/me.js';
import botRoutes from './routes/bots.js';
import customerRoutes from './routes/admin-customers.js';
import catalogRoutes from './routes/catalog.js';
import adminCommerceRoutes, { customerOrderRoutes } from './routes/commerce.js';

const app = Fastify({ logger: true, trustProxy: env.NODE_ENV === 'production' });

await app.register(helmet);
await app.register(cors, {
  origin: corsOrigins.length ? corsOrigins : env.NODE_ENV !== 'production',
  credentials: true
});
await app.register(prismaPlugin);
await app.register(authPlugin);

app.get('/health', async () => ({ status: 'ok', service: 'botify-core', time: new Date().toISOString() }));
await app.register(authRoutes, { prefix: '/v1/auth' });
await app.register(meRoutes, { prefix: '/v1/me' });
await app.register(botRoutes, { prefix: '/v1/bots' });
await app.register(customerRoutes, { prefix: '/v1/admin/customers' });
await app.register(catalogRoutes, { prefix: '/v1/catalog' });
await app.register(customerOrderRoutes, { prefix: '/v1/orders' });
await app.register(adminCommerceRoutes, { prefix: '/v1/admin' });

app.setErrorHandler((error, request, reply) => {
  request.log.error({ err: error }, 'Unhandled request error');
  reply.code(500).send({ error: 'INTERNAL_SERVER_ERROR' });
});

try {
  await app.listen({ port: env.PORT, host: env.HOST });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
