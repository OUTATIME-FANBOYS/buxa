import { describe, expect, it } from 'vitest';
import { discoverRoutes } from '../scripts/smoke-routes';

describe('smoke-routes route discovery', () => {
  it('discovers every page and API route', () => {
    const routes = discoverRoutes();
    const pages = routes.filter(r => r.type === 'PAGE');
    const apis = routes.filter(r => r.type === 'API');

    // 18 API routes: the attendance CSV export, the staff reports CSV export and the guardian calendar download. 52 pages (the class register and the kiosk added): Phase 5's 44
    // (with the placement board), /parent/schedule, /parent/attendance, /parent/contact, the teacher's /camp/students page, and the
    // instructor portal's two pages (behind a flag), less the old Manage access page, which is now in-table editing on Team access, plus the five account pages (two-step,
    // forgot password, the email link, new password and change password).
    expect(pages).toHaveLength(62);
    expect(apis).toHaveLength(20);
    expect(routes).toHaveLength(82);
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
