import { afterEach, describe, expect, it, vi } from 'vitest';

const removeExpired = vi.fn(() => Promise.resolve(3));
vi.mock('@buxa/server/shared/runtime', () => ({
  getRuntime: () => ({
    config: { cronSecret: process.env.CRON_SECRET },
    services: { assistant: { chats: { removeExpired } } },
  }),
}));

const { GET } = await import('./route');

const URL_UNDER_TEST = 'http://localhost/api/cron/delete-old-chats';

describe('GET /api/cron/delete-old-chats', () => {
  afterEach(() => {
    delete process.env.CRON_SECRET;
    removeExpired.mockClear();
  });

  it('does no work without the secret', async () => {
    expect((await GET(new Request(URL_UNDER_TEST))).status).toBe(503);
    process.env.CRON_SECRET = 'a-long-random-test-secret';
    expect((await GET(new Request(URL_UNDER_TEST))).status).toBe(401);
    expect(removeExpired).not.toHaveBeenCalled();
  });

  it('deletes and reports the count with the secret', async () => {
    process.env.CRON_SECRET = 'a-long-random-test-secret';
    const response = await GET(
      new Request(URL_UNDER_TEST, { headers: { authorization: 'Bearer a-long-random-test-secret' } }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('3');
  });
});
