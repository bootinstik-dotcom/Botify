import type { FastifyPluginAsync } from 'fastify';
import { env } from '../lib/env.js';

type TelegramMessage = {
  message_id: number;
  text?: string;
  chat: { id: number | string; type: string };
  from?: {
    id: number;
    username?: string;
    first_name?: string;
    last_name?: string;
    language_code?: string;
  };
};

type TelegramUpdate = { update_id: number; message?: TelegramMessage };

async function telegramCall<T>(method: string, payload: Record<string, unknown>): Promise<T> {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000)
  });
  const result = await response.json() as { ok: boolean; result?: T; description?: string };
  if (!response.ok || !result.ok) throw new Error(result.description ?? `Telegram API ${method} failed`);
  return result.result as T;
}

async function sendStartMessage(chatId: number | string, firstName?: string) {
  const name = firstName?.trim() || 'دوست عزیز';
  return telegramCall('sendMessage', {
    chat_id: chatId,
    text: `سلام ${name} 👋\nبه BOTIFY خوش اومدی!\n\nاز طریق دکمه زیر وارد پنل شو و ربات‌هات رو مدیریت کن.`,
    reply_markup: {
      inline_keyboard: [[{
        text: 'ورود به پنل BOTIFY',
        icon_custom_emoji_id: '5983399041197675256',
        style: 'primary',
        web_app: { url: env.PUBLIC_APP_URL }
      }]]
    }
  });
}

const telegramWebhookRoutes: FastifyPluginAsync = async app => {
  app.post('/webhook', async (request, reply) => {
    const suppliedSecret = request.headers['x-telegram-bot-api-secret-token'];
    if (suppliedSecret !== env.TELEGRAM_WEBHOOK_SECRET) {
      return reply.code(401).send({ error: 'UNAUTHORIZED_WEBHOOK' });
    }

    const update = request.body as TelegramUpdate;
    const message = update?.message;
    if (!message?.chat?.id || !message.from || typeof message.text !== 'string') {
      return reply.code(200).send({ ok: true });
    }

    const command = message.text.trim().split(/\\s+/, 1)[0]?.split('@')[0]?.toLowerCase();
    try {
      if (command === '/start') {
        await app.prisma.user.upsert({
          where: { telegramId: String(message.from.id) },
          create: {
            telegramId: String(message.from.id),
            username: message.from.username,
            firstName: message.from.first_name,
            lastName: message.from.last_name,
            languageCode: message.from.language_code ?? 'fa',
            ...(env.OWNER_TELEGRAM_IDS.split(',').map(v => v.trim()).includes(String(message.from.id))
              ? { role: 'OWNER' as const } : {})
          },
          update: {
            username: message.from.username,
            firstName: message.from.first_name,
            lastName: message.from.last_name,
            languageCode: message.from.language_code ?? 'fa'
          }
        });
        await sendStartMessage(message.chat.id, message.from.first_name);
      } else if (command === '/help') {
        try {
          await telegramCall('sendRichMessage', {
            chat_id: message.chat.id,
            rich_message: {
              is_rtl: true,
              blocks: [
                { type: 'heading', size: 2, text: 'راهنمای BOTIFY' },
                { type: 'paragraph', text: 'مرکز کنترل یکپارچه برای اتصال و مدیریت ربات‌ها، سفارش سرویس‌ها و دسترسی به دستیار هوشمند.' },
                { type: 'table', is_bordered: true, is_compact: true, cells: [
                  [
                    { text: 'بخش', is_header: true, align: 'right', valign: 'middle' },
                    { text: 'کاربرد', is_header: true, align: 'right', valign: 'middle' }
                  ],
                  [
                    { text: 'ربات‌های من', align: 'right', valign: 'middle' },
                    { text: 'اتصال و مدیریت ربات‌ها', align: 'right', valign: 'middle' }
                  ],
                  [
                    { text: 'بازار سرویس‌ها', align: 'right', valign: 'middle' },
                    { text: 'مشاهده پلن‌ها و ثبت سفارش', align: 'right', valign: 'middle' }
                  ],
                  [
                    { text: 'دستیار هوشمند', align: 'right', valign: 'middle' },
                    { text: 'راهنمایی و پشتیبانی هوشمند', align: 'right', valign: 'middle' }
                  ]
                ]},
                { type: 'buttons', align: 'center', buttons: [{
                  text: 'ورود به پنل BOTIFY',
                  style: 'primary',
                  web_app: { url: env.PUBLIC_APP_URL }
                }]},
                { type: 'paragraph', text: 'برای شروع دوباره از دستور /start استفاده کن.' }
              ]
            }
          });
        } catch (error) {
          request.log.warn({ err: error }, 'Rich help message unavailable; using standard message');
          await telegramCall('sendMessage', {
            chat_id: message.chat.id,
            text: 'راهنمای BOTIFY\n/start — شروع و ورود به پنل\n/help — نمایش راهنما',
            reply_markup: { inline_keyboard: [[{
              text: 'ورود به پنل BOTIFY',
              icon_custom_emoji_id: '5983399041197675256',
              style: 'primary',
              web_app: { url: env.PUBLIC_APP_URL }
            }]] }
          });
        }
      } else if (command?.startsWith('/')) {
        await telegramCall('sendMessage', {
          chat_id: message.chat.id,
          text: 'این دستور هنوز فعال نشده. برای ورود به پنل /start رو بزن.'
        });
      }
    } catch (error) {
      request.log.error({ err: error, updateId: update.update_id }, 'Telegram update handling failed');
      // Acknowledge the update to avoid an endless Telegram retry loop.
    }

    return reply.code(200).send({ ok: true });
  });
};

export async function registerTelegramWebhook(app: import('fastify').FastifyInstance) {
  const webhookUrl = new URL('/telegram/webhook', env.PUBLIC_APP_URL).toString();
  await telegramCall('setWebhook', {
    url: webhookUrl,
    secret_token: env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ['message'],
    drop_pending_updates: false
  });
  await telegramCall('setMyCommands', {
    commands: [
      { command: 'start', description: 'شروع و ورود به پنل BOTIFY' },
      { command: 'help', description: 'راهنمای استفاده' }
    ]
  });
  app.log.info({ webhookUrl }, 'Telegram webhook registered');
}

export default telegramWebhookRoutes;
