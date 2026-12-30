import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { users } from '../schema.js';

const ROLE_BY_TELEGRAM_ID = new Map([
  ['7048466991', 'OWNER'],
  ['858897695', 'ADMIN'],
]);

export default async function (_input, ctx) {
  const tg = ctx?.initData?.user;
  if (!tg?.id || !Number.isSafeInteger(Number(tg.id))) {
    throw new EndpointError('نشست معتبر تلگرام دریافت نشد. Mini App را از پروفایل یا منوی اصلی ربات باز کن.', {
      code: 'TELEGRAM_USER_CONTEXT_MISSING',
    });
  }

  const telegramId = Number(tg.id);
  const existing = await db.select().from(users)
    .where(eq(users.telegramId, telegramId)).get();

  const role = ROLE_BY_TELEGRAM_ID.get(String(telegramId)) || existing?.role || 'CUSTOMER';
  const profileData = {
    username: tg.username ?? null,
    firstName: tg.first_name ?? null,
    lastName: tg.last_name ?? null,
    languageCode: tg.language_code ?? 'fa',
    role,
    updatedAt: new Date(),
  };

  await db.insert(users).values({
    telegramId,
    ...profileData,
    status: existing?.status || 'ACTIVE',
  }).onConflictDoUpdate({
    target: users.telegramId,
    set: profileData,
  }).run();

  const user = await db.select().from(users)
    .where(eq(users.telegramId, telegramId)).get();

  if (!user || user.status !== 'ACTIVE') {
    throw new EndpointError('حساب شما در BOTIFY فعال نیست.', { code: 'ACCOUNT_NOT_ACTIVE' });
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
