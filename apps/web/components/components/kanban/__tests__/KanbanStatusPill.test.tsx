import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { KanbanStatusPill } from '../KanbanStatusPill';

const col = (name: string, kind: 'open' | 'active' | 'done') => ({ id: name, name, kind, version: 1 });

describe('KanbanStatusPill', () => {
  it('shows the status line icon and name in a glass pill of the status colour, with no emoji', () => {
    const html = renderToStaticMarkup(<KanbanStatusPill column={col('In Progress', 'active')} />);
    expect(html).toMatch(/<span class="status-pill status-orange">/);
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(html).toContain('In Progress</span>');
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u);
  });
  it('colours a column the owner named by its kind', () => {
    expect(renderToStaticMarkup(<KanbanStatusPill column={col('Waiting', 'open')} />)).toContain('status-blue');
    expect(renderToStaticMarkup(<KanbanStatusPill column={col('Shipped', 'done')} />)).toContain('status-green');
  });
});
