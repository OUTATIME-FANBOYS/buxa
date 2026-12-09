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
      s: makeState({
        boards: [board],
        people: [...fixturePeople, { ...creator, id: 'person-carl', name: 'Carl Outside' }],
        members: { [board.id]: members },
      }),
    };
    anchor = document.body.appendChild(document.createElement('button'));
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('lists each person once, with their access, and the creator as Owner', () => {
    render(true);
    const rows = [...(list()?.querySelectorAll('li') ?? [])];
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain(`${creator.name} (You)`);
    expect(rows[1]?.textContent).toContain(ana.name);
    expect(rows[2]?.textContent).toContain(bo.name);
    expect(rows.every(r => r.querySelector('.avatar'))).toBe(true);
    expect(list()?.textContent).toContain('Owner');
  });

  it('gives the creator no access menu, and gives each other member one', () => {
    render(true);
    expect(document.querySelectorAll('[aria-label^="Access for"]')).toHaveLength(2);
    expect(document.querySelector(`[aria-label="Access for ${creator.name}"]`)).toBeNull();
  });

  it('lets an admin change a member to view-only from the access menu, and saves it', () => {
    render(true);
    act(() => document.querySelector<HTMLButtonElement>(`[aria-label="Access for ${ana.name}"]`)?.click());
    const view = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(el =>
      el.textContent?.includes('Can view'),
    );
    act(() => view?.click());
    expect(actions().setMemberAccess).toHaveBeenCalledWith(board.id, ana.id, 'view');
  });

  it('removes a member from the access menu', () => {
    render(true);
    act(() => document.querySelector<HTMLButtonElement>(`[aria-label="Access for ${bo.name}"]`)?.click());
    const remove = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(el =>
      el.textContent?.includes('Remove'),
    );
    act(() => remove?.click());
    expect(actions().removeMember).toHaveBeenCalledWith(board.id, bo.id);
  });

  it('adds a camp member found by search', () => {
    const outsider = { ...creator, id: 'person-carl', name: 'Carl Outside' };
    render(true);
    const search = document.querySelector<HTMLInputElement>('input[type="search"]');
    if (!search) {
      throw new Error('missing search field');
    }
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, 'Carl');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const add = document.querySelector<HTMLButtonElement>('[aria-label="Matching people"] button');
    act(() => add?.click());
    expect(actions().addMember).toHaveBeenCalledWith(board.id, outsider.id);
  });

  const typeInto = (value: string) => {
    const search = document.querySelector<HTMLInputElement>('input[type="search"]');
    if (!search) {
      throw new Error('missing search field');
    }
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, value);
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('hides the people list while searching, and marks someone already on the project as Added', () => {
    render(true);
    typeInto(ana.name.slice(0, 3));
    expect(list()).toBeNull();
    const row = document.querySelector<HTMLElement>('[aria-label="Matching people"] li');
    expect(row?.textContent).toContain('Added');
    expect(row?.querySelector('button')).toBeNull();
  });

  it('offers a disabled invite for an email that matches nobody', () => {
    render(true);
    typeInto('new.person@example.com');
    const invite = [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Matching people"] button')].find(
      b => b.textContent === 'Invite',
    );
    expect(document.body.textContent).toContain('Invite new.person@example.com');
    expect(invite?.disabled).toBe(true);
  });

  it('shows a viewer the list with no controls and no search', () => {
    render(false);
    expect(document.querySelector('select')).toBeNull();
    expect(document.querySelector('input')).toBeNull();
    expect(document.querySelector('[aria-label^="Access for"]')).toBeNull();
    expect(list()?.textContent).toContain(ana.name);
  });
});
