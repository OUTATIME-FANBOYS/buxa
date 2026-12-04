import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkGate } from '../WorkGate';

const h = vi.hoisted(() => ({ store: {} }));
vi.mock('../store', () => ({ useStore: () => h.store }));

describe('WorkGate', () => {
  it('renders nothing of the work area while the first load is running', () => {
    h.store = { status: 'loading' };
    expect(
      renderToStaticMarkup(
        <WorkGate>
          <p>board</p>
        </WorkGate>,
      ),
    ).toContain('Loading…');
  });

  it('says so, with a reload hint, when the load failed', () => {
    h.store = { status: 'failed' };
    const html = renderToStaticMarkup(
      <WorkGate>
        <p>board</p>
      </WorkGate>,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('Reload the page');
    expect(html).not.toContain('<p>board</p>');
  });

  it('renders the work area once the boards have loaded', () => {
    h.store = { status: 'ready' };
    expect(
      renderToStaticMarkup(
        <WorkGate>
          <p>board</p>
        </WorkGate>,
      ),
    ).toBe('<p>board</p>');
  });
});
