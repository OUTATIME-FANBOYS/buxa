import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UiProvider } from '@buxa/middleware/providers/providers';

vi.mock('@/actions/scheduling', () => ({ createPoolAction: vi.fn(), updatePoolAction: vi.fn() }));

const { PoolsTable } = await import('../PoolsTable');
const NoDialog = () => null;
const CANOES = { id: '11111111-1111-4111-8111-111111111111', name: 'Canoes', units: 12 };

const render = (node: React.ReactNode) => renderToStaticMarkup(<UiProvider Dialog={NoDialog}>{node}</UiProvider>);

describe('PoolsTable', () => {
  it('lists each resource with its units and an Edit button named for it', () => {
    const html = render(<PoolsTable pools={[CANOES]} />);

    expect(html).toContain('>Canoes<');
    expect(html).toContain('>12<');
    expect(html).toContain('aria-label="Edit Canoes"');
  });

  it('says so when the camp has no resources yet', () => {
    const html = render(<PoolsTable pools={[]} />);

    expect(html).toContain('No resources yet');
    expect(html).not.toContain('<table');
  });
});
