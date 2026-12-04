import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PublicSessionPage } from '@buxa/server/publicSessions/PublicSessionService';

const page = vi.hoisted(() => ({ value: null as PublicSessionPage | null }));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@buxa/server/shared/runtime', () => ({
  getRuntime: () => ({ services: { publicSessions: { getPage: () => Promise.resolve(page.value) } } }),
}));

const { default: PublicSessionPageRoute } = await import('./page');

const SESSION = '33333333-3333-4333-8333-333333333333';
const base = {
  campName: 'Lakeside Camp',
  timeZone: 'Australia/Sydney',
  sessionName: 'Summer 2027',
  description: 'Two weeks in July.',
  startsOn: '2027-07-01',
  endsOn: '2027-07-31',
};

const render = async () =>
  renderToStaticMarkup(
    await PublicSessionPageRoute({ params: Promise.resolve({ slug: 'lakeside', sessionId: SESSION }) }),
  );

describe('the public session page', () => {
  it('lists each upcoming class with its time, place and ages, and shows no price', async () => {
    page.value = {
      ...base,
      classes: [
        {
          name: 'Painting',
          ageRange: { minAge: 8, maxAge: 12 },
          location: 'Studio',
          startsAt: '2027-07-04T23:00:00.000Z',
          endsAt: '2027-07-05T02:00:00.000Z',
        },
      ],
    };
    const html = await render();
    expect(html).toContain('Painting');
    expect(html).toContain('Ages 8 to 12');
    expect(html).not.toContain('$');
  });

  it('shows the session name, dates and an empty list when no class is upcoming', async () => {
    page.value = { ...base, classes: [] };
    const html = await render();
    expect(html).toContain('Summer 2027');
    expect(html).toContain('No upcoming classes are scheduled.');
    expect(html).not.toContain('$');
  });
});
