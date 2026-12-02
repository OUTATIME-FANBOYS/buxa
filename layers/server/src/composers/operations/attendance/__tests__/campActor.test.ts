import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@buxa/domain';
import { campActor, campClock, campZone } from '../campActor';

const h = vi.hoisted(() => ({ findCampContext: vi.fn(), getCamp: vi.fn(), requireSession: vi.fn(), cookies: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: h.cookies }));
vi.mock('../../../../shared/session', () => ({ requireSession: h.requireSession }));
vi.mock('../../../admin/camp/campContext', () => ({ findCampContext: h.findCampContext }));
vi.mock('../../../../shared/runtime', () => ({ getRuntime: () => ({ services: { orgs: { getCamp: h.getCamp } } }) }));

const ACTOR = { userId: 'u-1', role: 'owner' } as unknown as Actor;

describe('attendance camp actor', () => {
  beforeEach(() => vi.clearAllMocks());
  it('is the actor of the camp the person is working in, or null without one', async () => {
    h.findCampContext.mockResolvedValueOnce({ actor: ACTOR });
    expect(await campActor()).toBe(ACTOR);
    h.findCampContext.mockResolvedValueOnce(null);
    expect(await campActor()).toBeNull();
  });
  it('reads the camp time zone through the orgs service', async () => {
    h.getCamp.mockResolvedValueOnce({ timezone: 'Europe/London' });
    expect(await campZone(ACTOR)).toBe('Europe/London');
    expect(h.getCamp).toHaveBeenCalledWith(ACTOR);
  });
  it("uses the signed-in person's own clock, and 24 hour when they have not chosen one", async () => {
    h.getCamp.mockResolvedValue({ timezone: 'Europe/London', clockFormat: '24h' });
    h.cookies.mockResolvedValue(cookieJar({}));
    h.requireSession.mockResolvedValueOnce({ user: { clockFormat: '12h' } });
    expect((await campClock(ACTOR)).clockFormat).toBe('12h');
    h.requireSession.mockResolvedValueOnce({ user: { clockFormat: null } });
    expect((await campClock(ACTOR)).clockFormat).toBe('24h');
  });
  it("ignores the camp's clock format", async () => {
    h.getCamp.mockResolvedValue({ timezone: 'Europe/London', clockFormat: '12h' });
    h.cookies.mockResolvedValue(cookieJar({}));
    h.requireSession.mockResolvedValueOnce({ user: { clockFormat: null } });
    expect((await campClock(ACTOR)).clockFormat).toBe('24h');
  });
  it("shows times in the viewer's zone from the buxa_tz cookie, and keeps the camp zone for days", async () => {
    h.getCamp.mockResolvedValue({ timezone: 'Europe/London' });
    h.requireSession.mockResolvedValue({ user: { clockFormat: '24h' } });
    h.cookies.mockResolvedValue(cookieJar({ buxa_tz: 'Asia/Kolkata' }));
    expect(await campClock(ACTOR)).toEqual({
      timeZone: 'Europe/London',
      viewerZone: 'Asia/Kolkata',
      clockFormat: '24h',
    });
  });
  it('falls back to the camp zone for the viewer when the cookie is missing', async () => {
    h.getCamp.mockResolvedValue({ timezone: 'Europe/London' });
    h.requireSession.mockResolvedValue({ user: { clockFormat: '24h' } });
    h.cookies.mockResolvedValue(cookieJar({}));
    expect((await campClock(ACTOR)).viewerZone).toBe('Europe/London');
  });
  it('falls back to the camp zone for the viewer when the cookie is not an IANA zone', async () => {
    h.getCamp.mockResolvedValue({ timezone: 'Europe/London' });
    h.requireSession.mockResolvedValue({ user: { clockFormat: '24h' } });
    h.cookies.mockResolvedValue(cookieJar({ buxa_tz: 'Mars/Olympus_Mons' }));
    expect((await campClock(ACTOR)).viewerZone).toBe('Europe/London');
  });
});

/** A cookie store with just the given values, as `cookies()` returns it. */
function cookieJar(values: Record<string, string>) {
  return { get: (name: string) => (name in values ? { name, value: values[name] } : undefined) };
}
