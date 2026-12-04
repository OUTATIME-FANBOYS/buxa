import { afterEach, describe, expect, it, vi } from 'vitest';

const purgeDeletedBoardRowsEverywhere = vi.fn(() =>
  Promise.resolve({
    camps: 1,
    skipped: 0,
    failed: 0,
    tasks: 2,
    subtasks: 1,
    taskComments: 1,
    boardColumns: 0,
    activityLinesScrubbed: 3,
  }),
);
vi.mock('@buxa/server/kanban/PgKanbanPurge', () => ({ purgeDeletedBoardRowsEverywhere }));
vi.mock('@buxa/server/shared/runtime', () => ({
  getRuntime: () => ({
    config: { cronSecret: process.env.CRON_SECRET },
    pool: {},
    log: { info: () => undefined, warn: () => undefined, error: () => undefined },
  }),
}));

const { GET } = await import('./route');

const URL_UNDER_TEST = 'http://localhost/api/cron/purge-deleted-board-rows';
const SECRET = 'a-long-random-test-secret';

describe('GET /api/cron/purge-deleted-board-rows', () => {
  afterEach(() => {
    delete process.env.CRON_SECRET;
    purgeDeletedBoardRowsEverywhere.mockClear();
  });

  it('refuses a call without the secret, and runs nothing', async () => {
    process.env.CRON_SECRET = SECRET;
    const response = await GET(new Request(URL_UNDER_TEST));

    expect(response.status).toBe(401);
    expect(purgeDeletedBoardRowsEverywhere).not.toHaveBeenCalled();
  });

  it('refuses a call with the wrong secret, and runs nothing', async () => {
    process.env.CRON_SECRET = SECRET;
    const response = await GET(new Request(URL_UNDER_TEST, { headers: { authorization: 'Bearer guess' } }));

    expect(response.status).toBe(401);
    expect(purgeDeletedBoardRowsEverywhere).not.toHaveBeenCalled();
  });

  it('refuses a secret that is only a prefix of the real one', async () => {
    process.env.CRON_SECRET = SECRET;
    const response = await GET(new Request(URL_UNDER_TEST, { headers: { authorization: `Bearer ${SECRET}x` } }));

    expect(response.status).toBe(401);
    expect(purgeDeletedBoardRowsEverywhere).not.toHaveBeenCalled();
  });

  it('refuses every call, with 503 (misconfiguration), when CRON_SECRET is not set', async () => {
    const response = await GET(new Request(URL_UNDER_TEST, { headers: { authorization: 'Bearer anything' } }));

    expect(response.status).toBe(503);
    expect(purgeDeletedBoardRowsEverywhere).not.toHaveBeenCalled();
  });

  it('refuses a call without the secret with 503 too when CRON_SECRET is not set', async () => {
    const response = await GET(new Request(URL_UNDER_TEST));

    expect(response.status).toBe(503);
    expect(purgeDeletedBoardRowsEverywhere).not.toHaveBeenCalled();
  });

  it('runs the purge for a call with the secret, and answers with counts only', async () => {
    process.env.CRON_SECRET = SECRET;
    const response = await GET(new Request(URL_UNDER_TEST, { headers: { authorization: `Bearer ${SECRET}` } }));

    expect(response.status).toBe(200);
    expect(purgeDeletedBoardRowsEverywhere).toHaveBeenCalledOnce();
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ camps: 1, tasks: 2 });
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });
});
