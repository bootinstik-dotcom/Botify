import { db } from 'sdk';
import { eq } from 'sdk/db';
import { users } from '../schema.js';

const OWNER_TELEGRAM_IDS = new Set(['858897695']);

export default async function (_input, ctx) {
  const tg = ctx?.initData?.user;
  if (!tg?.id || !Number.isSafeInteger(tg.id)) {
    throw new Error('Telegram user context is missing');
  }

  const telegramId = Number(tg.id);
  const existing = await db.select().from(users)
    .where(eq(users.telegramId, telegramId)).get();

  const role = OWNER_TELEGRAM_IDS.has(String(telegramId))
    ? 'OWNER'
    : (existing?.role || 'CUSTOMER');

  await db.insert(users).values({
    telegramId,
    username: tg.username ?? null,
    firstName: tg.first_name ?? null,
    lastName: tg.last_name ?? null,
    languageCode: tg.language_code ?? 'fa',
    role,
    status: existing?.status || 'ACTIVE',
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

  const user = await db.select().from(users)
    .where(eq(users.telegramId, telegramId)).get();

  if (!user || user.status !== 'ACTIVE') {
    throw new Error('BOTIFY_ACCOUNT_NOT_ACTIVE');
  }

  return {
    id: String(user.telegramId),
    telegramId: String(user.telegramId),
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    languageCode: user.languageCode,
    role: user.role,
    status: user.status,
  };
}
