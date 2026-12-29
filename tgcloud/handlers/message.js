import { api } from 'sdk';

export default async function (message) {
  const text = (message.text || '').trim();
  const command = text.split(/\s+/, 1)[0].split('@')[0].toLowerCase();

  if (command === '/start') {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: 'به BOTIFY خوش اومدی! ✨\n\nبرای ورود، دکمه Menu ربات رو باز کن. پنل و بات اصلی روی Telegram Serverless اجرا می‌شن.',
    });
    return;
  }

  if (command === '/help') {
    await api.sendMessage({
      chat_id: message.chat.id,
      text: 'راهنمای BOTIFY\n/start — شروع\n/help — راهنما\n\nبرای ورود به پنل از دکمه Menu استفاده کن.',
    });
    return;
  }

  if (command === '/ping') {
    await api.sendMessage({ chat_id: message.chat.id, text: 'BOTIFY Serverless is online 🟢' });
  }
}
