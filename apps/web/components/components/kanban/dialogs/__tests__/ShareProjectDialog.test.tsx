// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { fixturePeople, makeBoard, makeMember, makeState } from '@buxa/shared';
import { ShareProjectDialog } from '@/components/components/kanban/dialogs';

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- Kept: the compiler needs this assertion to type the value; removing it fails typecheck.
const h = vi.hoisted(() => ({ store: {} as Record<string, unknown> }));
vi.mock('@buxa/middleware/providers/providers', () => ({ useStore: () => h.store }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ShareProjectDialog', () => {
  let root: Root;
  let anchor: HTMLButtonElement;
  const board = makeBoard();
  const [creator, ana, bo] = fixturePeople;
  const members = [
    makeMember(creator.id, creator.name, 'creator'),
    makeMember(ana.id, ana.name),
    makeMember(bo.id, bo.name),
  ];

  const list = () => document.querySelector('[aria-label="People with access"]');

  const render = (canManage: boolean) => {
    act(() =>
      root.render(
        <ShareProjectDialog project={board} canManage={canManage} anchor={anchor} onClose={() => undefined} />,
      ),
    );
  };

  const actions = () =>
    h.store.actions as Record<'addMember' | 'removeMember' | 'setMemberAccess', ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    h.store = {
      actions: {
        addMember: vi.fn(() => Promise.resolve({ kind: 'saved', value: null })),
        removeMember: vi.fn(() => Promise.resolve({ kind: 'saved', value: null })),
        setMemberAccess: vi.fn(() => Promise.resolve({ kind: 'saved', value: null })),
      },
      me: creator,
      s: makeState({ boards: [board], people: [...fixturePeople, { ...creator, id: 'person-carl', name: 'Carl Outside' }], members: { [board.id]: members } }),
    };
    anchor = document.body.appendChild(document.createElement('button'));
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('lists each person once, with their access on the same row, and the creator as Owner', () => {
    render(true);
    const rows = [...(list()?.querySelectorAll('li') ?? [])];
    expect(rows).toHaveLength(3);
    expect(rows.map(r => r.querySelector('span')?.textContent?.trim())).toEqual([
      `${creator.name} · Owner`,
      ana.name,
      bo.name,
    ]);
    expect(document.querySelectorAll('[aria-label="Matching people"]')).toHaveLength(0);
  });
  it('lets an admin change a member to view-only, and saves it', () => {
    render(true);
    const select = list()?.querySelector<HTMLSelectElement>('select');
    expect(select?.value).toBe('edit');
    act(() => {
      if (select) {
        select.value = 'view';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    expect(actions().setMemberAccess).toHaveBeenCalledWith(board.id, ana.id, 'view');
  });

  it('never offers to change or remove the creator: only the other two rows have a dropdown and a remove button', () => {
    render(true);
    expect(list()?.querySelectorAll('select')).toHaveLength(2);
    expect(list()?.querySelectorAll('button')).toHaveLength(2);
  });

  it('adds a camp member found by search', () => {
    const outsider = { ...creator, id: 'person-carl', name: 'Carl Outside' };
    render(true);
    const search = document.querySelector<HTMLInputElement>('input[type="search"]');
    expect(search).not.toBeNull();
    if (!search || !outsider) {
      throw new Error('missing search field or outsider');
    }
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        search,
        'Carl',
      );
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const match = document.querySelector<HTMLButtonElement>('[aria-label="Matching people"] button');
    act(() => match?.click());
    expect(actions().addMember).toHaveBeenCalledWith(board.id, outsider.id);
  });

  it('shows a viewer the list with no controls and no search', () => {
    render(false);
    expect(document.querySelector('select')).toBeNull();
    expect(document.querySelector('input')).toBeNull();
    expect(list()?.querySelectorAll('button')).toHaveLength(0);
    expect(list()?.textContent).toContain(ana.name);
  });
});
