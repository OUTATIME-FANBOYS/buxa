import { afterEach, describe, expect, it, vi } from 'vitest';
import vercel from '../apps/web/vercel.json';

// The Worker has its own types (Cloudflare's), so it is loaded by a path the root type check does not follow.
const WORKER = '../apps/ops/cloudflare-cron/src/index';
type Worker = { default: { scheduled(controller: unknown, env: object): Promise<void> } };
const scheduled = async (url: string) =>
  ((await import(/* @vite-ignore */ WORKER)) as Worker).default.scheduled(
    {},
    { CAMP_URL: url, CRON_SECRET: 'test-only' },
  );

const RETENTION_ROUTES = ['/api/cron/purge-deleted-board-rows', '/api/cron/release-expired-holds'];

describe('scheduler Worker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends the secret only to an https address', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(scheduled('http://camp.example.test')).rejects.toThrow('https');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not follow a redirect, and counts it as a failed run', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(null, { status: 302 })));
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(scheduled('https://camp.example.test')).rejects.toThrow('302');
    for (const call of fetch.mock.calls as unknown as [URL, RequestInit][]) {
      expect(call[1].redirect).toBe('manual');
    }
  });

  it('runs the retention jobs, as does Vercel Cron', async () => {
    const fetch = vi.fn<(url: URL) => Promise<Response>>(() => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await scheduled('https://camp.example.test');
    const called = fetch.mock.calls.map(call => call[0].pathname);
    expect(called).toEqual(expect.arrayContaining(RETENTION_ROUTES));
    expect(vercel.crons.map(c => c.path)).toEqual(expect.arrayContaining(RETENTION_ROUTES));
  });
});
