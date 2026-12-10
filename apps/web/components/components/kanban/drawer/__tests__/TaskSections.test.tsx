import { ConfirmDialog } from '@/components/components';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeTask } from '@buxa/shared';
import { UiProvider } from '@buxa/middleware/providers/UiProvider';
import { TaskSections } from '@/components/components/kanban/drawer';

vi.mock('@buxa/middleware/providers/store', () => ({ useStore: () => ({ actions: {}, s: { activity: [] } }) }));

describe('TaskSections', () => {
  it('shows subtasks, then the discussion, below a saved task', () => {
    const html = renderToStaticMarkup(
      <UiProvider Dialog={ConfirmDialog}>
        <TaskSections task={makeTask({ id: 't-1' })} ro={false} members={[]} userById={() => undefined} />
      </UiProvider>,
    );
    const order = ['>Subtasks</h3>', 'role="tablist"'].map(s => html.indexOf(s));
    expect(order.every(i => i >= 0)).toBe(true);
    expect(order[0]).toBeLessThan(order[1]);
    // Attachments are not built yet: the section shows, with its control disabled and marked not yet implemented.
    expect(html).toContain('Attachments');
    expect(html).toContain('Not yet implemented');
    expect(html).toMatch(/<button[^>]*disabled[\s\S]*?Add file<\/button>/);
  });
});
