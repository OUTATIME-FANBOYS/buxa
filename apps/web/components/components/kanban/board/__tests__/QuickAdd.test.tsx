import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { fixturePeople, makeBoard } from '@buxa/shared';
import { QuickAdd } from '@/components/components/kanban/board';

const h = vi.hoisted(() => ({ store: {} }));
vi.mock('@buxa/middleware/providers/store', () => ({ useStore: () => h.store }));

describe('QuickAdd', () => {
  beforeEach(() => {
    h.store = { actions: { createTask: () => 'x' }, me: fixturePeople[0] };
  });

  it('is a labelled box for a new task in the column, with Add and Done', () => {
    const project = makeBoard();
    const html = renderToStaticMarkup(
      <QuickAdd project={project} column={project.columns[1]} onDone={() => undefined} />,
    );
    expect(html).toContain('aria-label="New task in Doing"');
    expect(html).toContain('placeholder="What needs doing?"');
    expect(html).toContain('>Add</span></button>');
    expect(html).toContain('>Done</span></button>');
  });
});
