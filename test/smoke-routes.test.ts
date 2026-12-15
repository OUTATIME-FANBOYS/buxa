import { describe, expect, it } from 'vitest';
import { discoverRoutes } from '../scripts/smoke-routes';

describe('smoke-routes route discovery', () => {
  it('discovers all 44 pages and 16 API routes (60 total)', () => {
    const routes = discoverRoutes();
    const pages = routes.filter(r => r.type === 'PAGE');
    const apis = routes.filter(r => r.type === 'API');

    // 16 API routes: the attendance CSV export (/camp/attendance/export) was added with the check-in tabs; the agents page is gone.
    // 43 pages: three parent portal pages were added (/parent, /parent/children/[personId], /parent/link/[token]). 44 with the placement board (/camp/sessions/[sessionId]/placement).
    expect(pages).toHaveLength(44);
    expect(apis).toHaveLength(16);
    expect(routes).toHaveLength(60);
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
