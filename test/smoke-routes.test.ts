import { describe, expect, it } from 'vitest';
import { discoverRoutes } from '../scripts/smoke-routes';

describe('smoke-routes route discovery', () => {
  it('discovers all 45 pages and 17 API routes (62 total)', () => {
    const routes = discoverRoutes();
    const pages = routes.filter(r => r.type === 'PAGE');
    const apis = routes.filter(r => r.type === 'API');

    // 17 API routes: the attendance CSV export (/camp/attendance/export) and the guardian's calendar download (/parent/schedule/calendar).
    // 45 pages: five parent portal pages (/parent, /parent/children/[personId], /parent/link/[token], /parent/schedule, /parent/attendance).
    expect(pages).toHaveLength(45);
    expect(apis).toHaveLength(17);
    expect(routes).toHaveLength(62);
  });

  it('generates valid URLs for dynamic route parameters', () => {
    const routes = discoverRoutes();
    for (const route of routes) {
      // A dot is allowed for a file-style route such as /roster.csv.
      expect(route.url).toMatch(/^\/[a-zA-Z0-9_\-\/.]*$/);
      expect(route.url).not.toContain('[');
      expect(route.url).not.toContain(']');
      expect(route.url).not.toContain('(');
      expect(route.url).not.toContain(')');
    }
  });

  it('includes key critical routes', () => {
    const routes = discoverRoutes();
    const urls = new Set(routes.map(r => r.url));

    expect(urls.has('/')).toBe(true);
    expect(urls.has('/sign-in')).toBe(true);
    expect(urls.has('/camp')).toBe(true);
    expect(urls.has('/health')).toBe(true);
    expect(urls.has('/ready')).toBe(true);
    expect(urls.has('/v1/me')).toBe(true);
    expect(urls.has('/camp/sessions/import/template')).toBe(true);
  });
});
