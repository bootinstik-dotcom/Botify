import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1),
  TELEGRAM_BOT_TOKEN: z.string().min(20),
  TELEGRAM_WEBHOOK_AUTOREGISTER: z.enum(['true', 'false']).default('false').transform(value => value === 'true'),
  TELEGRAM_INIT_DATA_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(86400),
  SESSION_SECRET: z.string().min(32),
  TOKEN_ENCRYPTION_KEY: z.string().regex(/^[a-fA-F0-9]{64}$/, 'Must be 32 bytes encoded as 64 hex characters'),
  CORS_ORIGINS: z.string().default(''),
  OWNER_TELEGRAM_IDS: z.string().default(''),
  PUBLIC_APP_URL: z.string().url().default('https://botify.go.altare.global'),
  TELEGRAM_WEBHOOK_SECRET: z.string().min(32).default(process.env.SESSION_SECRET ?? ''),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.8-flash'),
  ALTARE_API_TOKEN: z.string().optional().default(''),
  ALTARE_TOKEN: z.string().optional().default(''),
  BOTIFY_ALTARE_TOKEN: z.string().optional().default('')
});

export const env = schema.parse(process.env);
export const corsOrigins = env.CORS_ORIGINS.split(',').map(v => v.trim()).filter(Boolean);
