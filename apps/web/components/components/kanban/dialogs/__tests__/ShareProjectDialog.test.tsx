import { ConfirmDialog } from '@/components/components';
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { UiProvider } from '@buxa/middleware/providers/UiProvider';
import { fixturePeople, makeBoard, makeMember, makeState } from '@buxa/shared';
import { ShareProjectDialog } from '@/components/components/kanban/dialogs';

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- Kept: the compiler needs this assertion to type the value; removing it fails typecheck.
const h = vi.hoisted(() => ({ store: {} as Record<string, unknown> }));
vi.mock('@buxa/middleware/providers/providers', () => ({ useStore: () => h.store }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ShareProjectDialog', () => {
  let root: Root;
  const board = makeBoard();
  const [creator, ana, bo] = fixturePeople;
  const members = [
    makeMember(creator.id, creator.name, 'creator'),
    makeMember(ana.id, ana.name),
    makeMember(bo.id, bo.name),
  ];

  /** The dropdowns sit in the list in order; the creator has none, so Ana's is the first. */
  const anaSelect = () =>
    document.querySelectorAll<HTMLSelectElement>('[aria-label="People with access"] select')[0] ?? null;

  const render = (canManage: boolean) => {
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <ShareProjectDialog project={board} canManage={canManage} onClose={() => undefined} />
        </UiProvider>,
      ),
    );
  };

  beforeEach(() => {
    h.store = {
      actions: {
        addMember: vi.fn(() => Promise.resolve({ kind: 'saved', value: members[1] })),
        removeMember: vi.fn(() => Promise.resolve({ kind: 'saved', value: null })),
        setMemberAccess: vi.fn(() => Promise.resolve({ kind: 'saved', value: null })),
      },
      me: creator,
      s: makeState({ boards: [board], people: fixturePeople, members: { [board.id]: members } }),
    };
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('lists everyone on the project with their access, and the creator as Owner', () => {
    render(true);
    const list = document.querySelector('[aria-label="People with access"]');
    expect(list?.textContent).toContain(ana.name);
    expect(list?.textContent).toContain('Owner');
    expect(anaSelect()?.value).toBe('edit');
  });

  it('lets an admin change a member to view-only, and saves it', () => {
    render(true);
    const select = anaSelect();
    expect(select).not.toBeNull();
    act(() => {
      if (select) {
        select.value = 'view';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    expect((h.store.actions as { setMemberAccess: ReturnType<typeof vi.fn> }).setMemberAccess).toHaveBeenCalledWith(
      board.id,
      ana.id,
      'view',
    );
  });

  it('never offers to change or remove the creator: only the other two rows have a dropdown and a remove button', () => {
    render(true);
    expect(document.querySelectorAll('[aria-label="People with access"] select')).toHaveLength(2);
    expect(document.querySelectorAll('[aria-label="People with access"] button')).toHaveLength(2);
  });

  it('shows a viewer the list with no controls', () => {
    render(false);
    expect(document.querySelector('select')).toBeNull();
    expect(document.querySelector('input')).toBeNull();
    expect(document.querySelector('[aria-label="People with access"]')?.textContent).toContain(ana.name);
  });
});
