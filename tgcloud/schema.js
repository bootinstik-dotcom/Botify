import { table, integer, text, sql, index } from 'sdk/db';

export const users = table('users', {
  telegramId: integer('telegram_id').primaryKey(),
  username: text('username'),
  firstName: text('first_name'),
  lastName: text('last_name'),
  languageCode: text('language_code').default('fa'),
  role: text('role').notNull().default('CUSTOMER'),
  status: text('status').notNull().default('ACTIVE'),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
}, (t) => ({
  roleStatusIdx: index('idx_users_role_status').on(t.role, t.status),
}));

export const bots = table('bots', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerTelegramId: integer('owner_telegram_id').notNull(),
  name: text('name').notNull(),
  username: text('username'),
  telegramBotId: integer('telegram_bot_id'),
  tokenCiphertext: text('token_ciphertext'),
  status: text('status').notNull().default('DRAFT'),
  runtime: text('runtime').default('ALTARE'),
  runtimeAppId: text('runtime_app_id'),
  lastHeartbeat: integer('last_heartbeat', { mode: 'timestamp' }),
  lastError: text('last_error'),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
}, (t) => ({
  ownerIdx: index('idx_bots_owner').on(t.ownerTelegramId),
  statusIdx: index('idx_bots_status').on(t.status),
}));
