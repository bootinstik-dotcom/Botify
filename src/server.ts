import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { env, corsOrigins } from './lib/env.js';
import prismaPlugin from './plugins/prisma.js';
import authPlugin from './plugins/authenticate.js';
import authRoutes from './routes/auth.js';
import meRoutes from './routes/me.js';
import botRoutes from './routes/bots.js';
import customerRoutes from './routes/admin-customers.js';
import catalogRoutes from './routes/catalog.js';
import adminCommerceRoutes, { customerOrderRoutes } from './routes/commerce.js';
import telegramWebhookRoutes, { registerTelegramWebhook } from './routes/telegram.js';
import platformRoutes from './routes/platform.js';
import { botRuntimeManagementRoutes, botRuntimeWebhookRoutes } from './routes/bot-runtime.js';

const app = Fastify({ logger: true, trustProxy: env.NODE_ENV === 'production' });

await app.register(helmet, {
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://telegram.org'],
      styleSrc: ["'self'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'self'", 'https://web.telegram.org', 'https://*.telegram.org'],
      formAction: ["'self'"]
    }
  }
});
await app.register(cors, {
  origin: corsOrigins.length ? corsOrigins : env.NODE_ENV !== 'production',
  credentials: true
});
await app.register(prismaPlugin);
await app.register(authPlugin);

// Serve the Telegram Mini App from the same origin as the API.
app.get('/', async (_request, reply) => {
  const page = await readFile(resolve(process.cwd(), 'public/index.html'));
  return reply.header('Cache-Control', 'no-store, max-age=0').type('text/html; charset=utf-8').send(page);
});
app.get('/app.js', async (_request, reply) => {
  const asset = await readFile(resolve(process.cwd(), 'public/app.js'));
  return reply.header('Cache-Control', 'no-store, max-age=0').type('application/javascript; charset=utf-8').send(asset);
});
app.get('/styles.css', async (_request, reply) => {
  const asset = await readFile(resolve(process.cwd(), 'public/styles.css'));
  return reply.header('Cache-Control', 'no-store, max-age=0').type('text/css; charset=utf-8').send(asset);
});

// This check includes PostgreSQL, so platform health checks only pass when Neon is reachable.
app.get('/health', async (_request, reply) => {
  try {
    await app.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok', service: 'botify-core', database: 'connected', time: new Date().toISOString() };
  } catch (error) {
    app.log.error({ err: error }, 'Database health check failed');
    return reply.code(503).send({ status: 'degraded', service: 'botify-core', database: 'unavailable', time: new Date().toISOString() });
  }
});

await app.register(authRoutes, { prefix: '/v1/auth' });
await app.register(meRoutes, { prefix: '/v1/me' });
await app.register(botRoutes, { prefix: '/v1/bots' });
await app.register(botRuntimeManagementRoutes, { prefix: '/v1/bots' });
await app.register(customerRoutes, { prefix: '/v1/admin/customers' });
await app.register(catalogRoutes, { prefix: '/v1/catalog' });
await app.register(customerOrderRoutes, { prefix: '/v1/orders' });
await app.register(adminCommerceRoutes, { prefix: '/v1/admin' });
await app.register(platformRoutes, { prefix: '/v1' });
await app.register(telegramWebhookRoutes, { prefix: '/telegram' });
await app.register(botRuntimeWebhookRoutes, { prefix: '/telegram' });

app.setErrorHandler((error, request, reply) => {
  request.log.error({ err: error }, 'Unhandled request error');
  reply.code(500).send({ error: 'INTERNAL_SERVER_ERROR' });
});

try {
  await app.listen({ port: env.PORT, host: env.HOST });
  try {
    if (env.TELEGRAM_WEBHOOK_AUTOREGISTER) {
      await registerTelegramWebhook(app);
    } else {
      app.log.info('Master Telegram webhook auto-registration is disabled; existing webhook is left untouched');
    }
  } catch (error) {
    app.log.error({ err: error }, 'Telegram webhook registration failed; API remains online');
  }
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
