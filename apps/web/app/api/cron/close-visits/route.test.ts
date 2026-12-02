import { afterEach, describe, expect, it, vi } from 'vitest';

const closeCamperVisitsEverywhere = vi.fn(() => Promise.resolve({ camps: 1, closed: 2 }));
vi.mock('@buxa/server/shared/runtime', () => ({
  getRuntime: () => ({
    config: { cronSecret: process.env.CRON_SECRET },
    services: { attendance: { closeCamperVisitsEverywhere } },
  }),
}));

const { GET } = await import('./route');

const URL_UNDER_TEST = 'http://localhost/api/cron/close-visits';
const SECRET = 'a-long-random-test-secret';

describe('GET /api/cron/close-visits', () => {
  afterEach(() => {
    delete process.env.CRON_SECRET;
    closeCamperVisitsEverywhere.mockClear();
  });

  it('refuses every call when CRON_SECRET is not set, and closes nothing', async () => {
    const response = await GET(new Request(URL_UNDER_TEST, { headers: { authorization: 'Bearer anything' } }));

    expect(response.status).toBe(503);
    expect(closeCamperVisitsEverywhere).not.toHaveBeenCalled();
  });

  it('refuses a call without the secret', async () => {
    process.env.CRON_SECRET = SECRET;
    const response = await GET(new Request(URL_UNDER_TEST));

    expect(response.status).toBe(401);
    expect(closeCamperVisitsEverywhere).not.toHaveBeenCalled();
  });

  it('refuses a call with the wrong secret', async () => {
    process.env.CRON_SECRET = SECRET;
    const response = await GET(new Request(URL_UNDER_TEST, { headers: { authorization: 'Bearer guess' } }));

    expect(response.status).toBe(401);
    expect(closeCamperVisitsEverywhere).not.toHaveBeenCalled();
  });

  it('runs the check-out for a call with the secret, and returns the sweep', async () => {
    process.env.CRON_SECRET = SECRET;
    const response = await GET(new Request(URL_UNDER_TEST, { headers: { authorization: `Bearer ${SECRET}` } }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ camps: 1, closed: 2 });
    expect(closeCamperVisitsEverywhere).toHaveBeenCalledOnce();
  });
});
