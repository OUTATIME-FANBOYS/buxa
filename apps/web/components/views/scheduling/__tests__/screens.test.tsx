import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Role } from '@buxa/domain';
import { UiProvider } from '@buxa/middleware/providers/providers';

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
);
const camp: { role: Role } = vi.hoisted(() => ({ role: 'owner' }));

vi.mock('next/navigation', () => ({ notFound }));
vi.mock('@/actions/scheduling', () => ({
  createPoolAction: vi.fn(),
  updatePoolAction: vi.fn(),
  upsertRuleAction: vi.fn(),
  deleteRuleAction: vi.fn(),
  createBookingAction: vi.fn(),
}));
vi.mock('@buxa/server/composers/index.server', () => ({
  campContext: () => Promise.resolve({ actor: { userId: 'u-1', orgId: 'o-1', role: camp.role } }),
  campClock: () =>
    Promise.resolve({ timeZone: 'Australia/Sydney', viewerZone: 'Australia/Sydney', clockFormat: '24h' }),
  loadPools: () => Promise.resolve([{ id: 'p-1', name: 'Canoes', units: 12, notes: null }]),
  loadRules: () => Promise.resolve([]),
  loadBookings: () => Promise.resolve([]),
  loadConflictReport: () => Promise.resolve({ pools: [], staff: [] }),
  loadPersonOptions: () => Promise.resolve([{ id: 'x-1', name: 'Rosa Delgado' }]),
}));

const { BookingsScreen, PoolsScreen, RulesScreen } = await import('../index');
const NoDialog = () => null;
const page = async (node: Promise<React.ReactElement>) =>
  renderToStaticMarkup(<UiProvider Dialog={NoDialog}>{await node}</UiProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  camp.role = 'owner';
});

describe('the resources pages: who may see what', () => {
  it('answers a viewer with not-found on every scheduling page', async () => {
    camp.role = 'viewer';

    await expect(BookingsScreen({})).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(PoolsScreen()).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(RulesScreen()).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('lets staff open bookings and book, but not change resources or rules', async () => {
    camp.role = 'staff';

    const html = await page(BookingsScreen({}));
    expect(html).toContain('Bookings');
    expect(html).toContain('>Book<');
    await expect(PoolsScreen()).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(RulesScreen()).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('lets an admin manage resources and rules', async () => {
    camp.role = 'admin';

    expect(await page(PoolsScreen())).toContain('Add resource');
    expect(await page(RulesScreen())).toContain('Add rule');
  });

  it('shows the owner the resources, the rules and the bookings screen', async () => {
    camp.role = 'owner';

    const resources = await page(PoolsScreen());
    expect(resources).toContain('Canoes');
    expect(resources).toContain('Resources');
    expect(await page(RulesScreen())).toContain('No rules yet');
    expect(await page(BookingsScreen({ from: '2026-12-03', to: '2026-12-04' }))).toContain('Clashes');
  });
});
