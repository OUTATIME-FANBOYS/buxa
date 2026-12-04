import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TaskTopBar } from '@/components/components/kanban/topbar';

const h = vi.hoisted(() => ({ store: {} }));
vi.mock('@buxa/middleware/providers/store', () => ({ useStore: () => h.store }));
vi.mock('@buxa/middleware/providers/TaskDrawerContext', () => ({
  useTaskDrawer: () => ({ openTask: () => undefined }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }) }));

describe('TaskTopBar', () => {
  beforeEach(() => {
    h.store = { wsTasks: [], kindOf: () => 'open', me: null };
  });

  it('shows no save note: the board saves each change on the server as it is made', () => {
    const html = renderToStaticMarkup(<TaskTopBar account={<span>account-menu</span>} items={[]} unread={0} />);
    expect(html).not.toContain('save-state');
    expect(html).not.toContain('Saving');
  });

  it('places Help, notifications and the account menu in that order, with no search control', () => {
    const html = renderToStaticMarkup(<TaskTopBar account={<span>account-menu</span>} items={[]} unread={0} />);
    const at = (s: string) => html.indexOf(s);
    expect(html).toContain('aria-label="Help"');
    expect(html).toContain('aria-label="Notifications"');
    expect(html).not.toContain('Search all tasks');
    expect(at('aria-label="Help"')).toBeLessThan(at('aria-label="Notifications"'));
    expect(at('aria-label="Notifications"')).toBeLessThan(at('account-menu'));
  });
});
