// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { navFor, navViewerOf } from '@buxa/shared';
import { ROUTES } from '@/config/routes';
import { AgentRun } from '../AgentRun';
import { AgentTree } from '../AgentTree';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLElement;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
});

function render(element: ReactElement): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(element));

  return container;
}

const press = (label: string) => {
  const found = [...container.querySelectorAll('button')].find(b => b.textContent === label);
  act(() => found?.click());
};

const inSidebar = (role: 'admin' | 'staff', flag: boolean) =>
  navFor(navViewerOf({ role }, false, false, flag)).some(item => item.href === ROUTES.agents);

describe('agent screens', () => {
  it('are in the sidebar for admins only, and only while the flag is on', () => {
    expect(inSidebar('admin', true)).toBe(true);
    expect(inSidebar('admin', false)).toBe(false);
    expect(inSidebar('staff', true)).toBe(false);
  });

  it('shows each agent with its trigger', () => {
    expect(render(<AgentTree />).textContent).toContain('A place is freed');
  });

  it('waits for a person, then records what they chose', () => {
    const view = render(<AgentRun />);
    expect(view.textContent).toContain('Not started');
    press('Stop the run');
    expect(view.textContent).toContain('You stopped the run. No email was sent.');
    expect(view.textContent).toContain('Not run');
  });
});
