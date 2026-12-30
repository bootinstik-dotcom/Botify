import { db, EndpointError } from 'sdk';
import { eq, desc } from 'sdk/db';
import { users, bots } from '../schema.js';

const ROLE_BY_TELEGRAM_ID = new Map([['7048466991', 'OWNER'], ['858897695', 'ADMIN']]);

async function currentUser(tg) {
  const telegramId = Number(tg.id);
  const old = await db.select().from(users).where(eq(users.telegramId, telegramId)).get();
  const role = ROLE_BY_TELEGRAM_ID.get(String(telegramId)) || old?.role || 'CUSTOMER';
  await db.insert(users).values({
    telegramId,
    username: tg.username ?? null,
    firstName: tg.first_name ?? null,
    lastName: tg.last_name ?? null,
    languageCode: tg.language_code ?? 'fa',
    role,
    status: old?.status || 'ACTIVE',
    updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: users.telegramId,
    set: {
      username: tg.username ?? null,
      firstName: tg.first_name ?? null,
      lastName: tg.last_name ?? null,
      languageCode: tg.language_code ?? 'fa',
      role,
      updatedAt: new Date(),
    },
  }).run();
  const user = await db.select().from(users).where(eq(users.telegramId, telegramId)).get();
  if (!user || user.status !== 'ACTIVE') throw new EndpointError('حساب شما در BOTIFY فعال نیست.', { code: 'ACCOUNT_NOT_ACTIVE' });
  return {
    id: String(user.telegramId), telegramId: String(user.telegramId),
    username: user.username, firstName: user.firstName, lastName: user.lastName,
    languageCode: user.languageCode, role: user.role, status: user.status,
  };
}

export default async function (input, ctx) {
  const tg = ctx?.initData?.user;
  if (!tg?.id || !Number.isSafeInteger(Number(tg.id))) {
    throw new EndpointError('اطلاعات معتبر تلگرام دریافت نشد.', { code: 'TELEGRAM_AUTH_REQUIRED' });
  }
  const user = await currentUser(tg);
  const path = String(input?.path || '');
  const method = String(input?.method || 'GET').toUpperCase();

  if (path === '/v1/auth/telegram' || path === '/v1/me') {
    return path === '/v1/auth/telegram'
      ? { user, session: { token: 'telegram-serverless-session', tokenType: 'Serverless', expiresIn: 0 } }
      : { user };
  }

  if (path === '/v1/bots' && method === 'GET') {
    const rows = await db.select().from(bots)
      .where(eq(bots.ownerTelegramId, Number(tg.id)))
      .orderBy(desc(bots.createdAt)).all();
    return { bots: rows.map(({ tokenCiphertext, ...bot }) => ({ ...bot, id: String(bot.id), telegramBotId: bot.telegramBotId ? String(bot.telegramBotId) : null })) };
  }

  if (path === '/v1/catalog' && method === 'GET') return { products: [] };
  if (path === '/v1/orders' && method === 'GET') return { orders: [] };
  if (path === '/v1/ai/status' && method === 'GET') return { configured: false, model: 'not-configured' };
  if (path === '/v1/admin/platform/servers' && method === 'GET') return { servers: [] };
  if (path === '/v1/admin/orders' && method === 'GET') return { orders: [] };
  if (path === '/v1/admin/products' && method === 'GET') return { products: [] };
  if (path === '/v1/admin/customers' && method === 'GET') return { customers: [] };

  if (path === '/v1/bots' && method === 'POST') {
    throw new EndpointError('ثبت ربات تا اتصال امن خزانه توکن و درگاه Altare موقتاً غیرفعال است.', { code: 'BOT_REGISTRATION_MIGRATION_PENDING' });
  }

  throw new EndpointError('این بخش هنوز به زیرساخت Telegram Serverless منتقل نشده است.', { code: 'FEATURE_MIGRATION_PENDING', path, method });
}
