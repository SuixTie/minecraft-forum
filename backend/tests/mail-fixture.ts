import { mock } from 'node:test';
import assert from 'node:assert/strict';
process.env.BREVO_API_KEY = 'isolated-test-key-not-real';
process.env.MAIL_FROM_EMAIL = 'forum@example.test';
export const deliveries: Array<{ email: string; code: string }> = [];
// Mock only HTTP, exercising the actual provider adapter. No real mail is sent.
export function mockEmailProvider() {
  return mock.method(globalThis, 'fetch', async (url: string | URL | Request, options?: RequestInit) => {
    assert.equal(String(url), 'https://api.brevo.com/v3/smtp/email');
    const payload = JSON.parse(String(options?.body));
    const code = payload.textContent.match(/Код подтверждения: (\d{6})/)?.[1];
    assert.ok(code);
    deliveries.push({ email: payload.to[0].email, code });
    return new Response(JSON.stringify({ messageId: '<test-only@example.test>' }), { status: 201 });
  });
}
