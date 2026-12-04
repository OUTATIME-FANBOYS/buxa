import { describe, expect, it, vi } from 'vitest';

const screen = vi.hoisted(() => vi.fn(() => null));
vi.mock('@/components/views/scheduling', () => ({ BookingsScreen: screen }));

const { default: BookingsRoute } = await import('./page');

describe('the bookings page', () => {
  it('passes the days from the address to the screen', async () => {
    const element = await BookingsRoute({ searchParams: Promise.resolve({ from: '2026-12-03', to: '2026-12-05' }) });

    expect(element.type).toBe(screen);
    expect(element.props).toEqual({ from: '2026-12-03', to: '2026-12-05' });
  });

  it('ignores a repeated parameter and leaves the default range to the screen', async () => {
    const element = await BookingsRoute({ searchParams: Promise.resolve({ from: ['2026-12-03', '2026-12-04'] }) });

    expect(element.props).toEqual({ from: undefined, to: undefined });
  });
});
