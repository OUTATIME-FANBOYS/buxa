import { describe, expect, it, vi } from 'vitest';
import { runScheduledJob } from '../cronAuth';

const SECRET = 'a-secret-of-16-plus-chars';
const request = (authorization?: string) =>
  new Request('https://camp.example/api/cron/x', authorization ? { headers: { authorization } } : undefined);

describe('runScheduledJob', () => {
  it('refuses with 503 when no secret is configured, and never runs the job', async () => {
    const job = vi.fn(() => Promise.resolve({ closed: 1 }));
    const res = await runScheduledJob(request(`Bearer ${SECRET}`), undefined, job);
    expect(res.status).toBe(503);
    expect(job).not.toHaveBeenCalled();
  });

  it('refuses a missing or wrong header with 401, and never runs the job', async () => {
    const job = vi.fn(() => Promise.resolve({}));
    expect((await runScheduledJob(request(), SECRET, job)).status).toBe(401);
    expect((await runScheduledJob(request('Bearer nope'), SECRET, job)).status).toBe(401);
    expect(job).not.toHaveBeenCalled();
  });

  it('runs the job and answers with its result as JSON', async () => {
    const res = await runScheduledJob(request(`Bearer ${SECRET}`), SECRET, () => Promise.resolve({ closed: 3 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ closed: 3 });
  });
});
