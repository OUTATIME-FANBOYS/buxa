// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Membership } from '@buxa/contracts';
import { CampSwitcher } from '@/components/components/camp';

const h = vi.hoisted(() => ({ select: vi.fn(() => Promise.resolve(undefined)), push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: h.push, refresh: h.refresh }) }));
vi.mock('@/actions/camp', () => ({ selectCampAction: h.select }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const camp = (role: Membership['role']) => ({ orgId: 'o-1', name: 'Camp Birchwood', role, slug: 'birchwood' });

describe('CampSwitcher "New camp…" by role', () => {
  let root: Root;
  beforeEach(() => {
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  const open = () =>
    act(() => {
      document.querySelector<HTMLButtonElement>('button[aria-label="Switch camp"]')?.click();
    });
  const labels = () => Array.from(document.querySelectorAll('[role="menuitem"]')).map(i => i.textContent?.trim());

  it('hides "New camp…" from a teacher (a viewer)', () => {
    const current = camp('viewer');
    act(() => root.render(<CampSwitcher camps={[current]} current={current} />));
    open();
    expect(labels()).toEqual(['Camp Birchwood']);
  });

  it('shows "New camp…" to an admin', () => {
    const current = camp('admin');
    act(() => root.render(<CampSwitcher camps={[current]} current={current} />));
    open();
    expect(labels()).toContain('New camp…');
  });
});
