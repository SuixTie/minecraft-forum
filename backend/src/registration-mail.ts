import { z } from 'zod';
import { fail } from './core.js';

export function mailConfiguration() {
  const key = process.env.BREVO_API_KEY?.trim();
  const sender = z.email().safeParse(process.env.MAIL_FROM_EMAIL?.trim());
  const name = process.env.MAIL_FROM_NAME?.trim() || 'Minecraft форум';
  if (!key || !sender.success || name.length > 100)
    fail(503, 'Отправка кодов пока не настроена. Обратитесь к администратору');
  return { key, sender: sender.data, name };
}

// Exporting the dependency allows isolated tests to replace transport, not production bypasses.
export const registrationMailer = {
  async send(email: string, code: string): Promise<void> {
    const config = mailConfiguration();
    let response: Response;
    try {
      response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': config.key, 'content-type': 'application/json', accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          sender: { email: config.sender, name: config.name },
          to: [{ email }],
          subject: 'Код подтверждения регистрации — Minecraft форум',
          htmlContent: `<p>Код подтверждения регистрации на Minecraft форуме:</p><p><strong>${code}</strong></p><p>Код действует 10 минут. Никому не сообщайте его.</p><p>Если вы не регистрировались, проигнорируйте письмо.</p>`,
          textContent: `Код подтверждения: ${code}\n\nКод действует 10 минут. Никому не сообщайте его.\nЕсли вы не регистрировались на Minecraft форуме, проигнорируйте письмо.`,
        }),
      });
    } catch {
      fail(503, 'Не удалось отправить код. Попробуйте позже');
    }
    // Never expose provider bodies (which can include personal data or diagnostics).
    if (!response.ok) fail(503, 'Почтовый сервис временно недоступен. Попробуйте позже');
    const data = await response.json().catch(() => null) as { messageId?: unknown } | null;
    if (!data || typeof data.messageId !== 'string')
      fail(503, 'Почтовый сервис не подтвердил приём письма. Попробуйте позже');
  },
};
