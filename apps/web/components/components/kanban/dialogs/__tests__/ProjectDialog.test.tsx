import { ConfirmDialog } from '@/components/components';
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { UiProvider } from '@buxa/middleware/providers/UiProvider';
import { fixturePeople, makeBoard, makeMember, makeState } from '@buxa/shared';
import { ProjectDialog } from '@/components/components/kanban/dialogs';

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- Kept: the compiler needs this assertion to type the value; removing it fails typecheck.
const h = vi.hoisted(() => ({ store: {} as Record<string, unknown>, push: vi.fn() }));
vi.mock('@buxa/middleware/providers/store', () => ({ useStore: () => h.store }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: h.push, refresh() {} }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ProjectDialog', () => {
  let root: Root;
  const board = makeBoard();
  beforeEach(() => {
    const [me] = fixturePeople;
    h.store = {
      actions: {
        createBoard: vi.fn(() => Promise.resolve({ kind: 'saved', value: makeBoard({ id: 'b-new' }) })),
        updateBoard: vi.fn(() => Promise.resolve({ kind: 'saved', value: board })),
      },
      me,
      s: makeState({
        boards: [board],
        people: fixturePeople,
        members: { [board.id]: [makeMember(me.id, me.name, 'creator')] },
      }),
    };
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('titles a new project', () => {
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <ProjectDialog onClose={() => undefined} />
        </UiProvider>,
      ),
    );
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('New project');
  });
  it('edits an existing project with its name filled in', () => {
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <ProjectDialog project={board} onClose={() => undefined} />
        </UiProvider>,
      ),
    );
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Edit project');
    // eslint-disable-next-line @typescript-eslint/non-nullable-type-assertion-style -- Kept: querySelector returns the wider Element, and a plain ! would not narrow it to the type this test calls methods on.
    expect((document.querySelector('input') as HTMLInputElement).value).toBe(board.name);
  });
  it('refuses a blank name before creating anything', () => {
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <ProjectDialog onClose={() => undefined} />
        </UiProvider>,
      ),
    );
    act(() => {
      // eslint-disable-next-line @typescript-eslint/non-nullable-type-assertion-style -- Kept: querySelector returns the wider Element, and a plain ! would not narrow it to the type this test calls methods on.
      (document.querySelector('form') as HTMLFormElement).dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    expect(document.querySelector('.field-error')?.textContent).toBe('Give the project a name.');
    expect((h.store.actions as { createBoard: ReturnType<typeof vi.fn> }).createBoard).not.toHaveBeenCalled();
  });

  it('creates a project with only its creator: people are added from the Share panel', () => {
    const createBoard = (h.store.actions as { createBoard: ReturnType<typeof vi.fn> }).createBoard;
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <ProjectDialog onClose={() => undefined} />
        </UiProvider>,
      ),
    );
    // No people picker in the dialog: the search box and its options belong to the Share panel now.
    expect(document.querySelector('input[type="search"]')).toBeNull();
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
    const name = document.querySelector<HTMLInputElement>('input');
    if (!name) {
      throw new Error('no name field');
    }
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(name, 'Lake week');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      // eslint-disable-next-line @typescript-eslint/non-nullable-type-assertion-style -- Kept: querySelector returns the wider Element, and a plain ! would not narrow it
      (document.querySelector('form') as HTMLFormElement).dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });

    // The server adds the creator. The dialog sends only the name, description and deadline.
    expect(createBoard).toHaveBeenCalledWith({ name: 'Lake week', description: '', deadline: null });
  });

  it('has no invite or member section: those live in the Share panel on the board', () => {
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <ProjectDialog onClose={() => undefined} />
        </UiProvider>,
      ),
    );

    expect(document.querySelector('input[type="email"]')).toBeNull();
    expect(document.body.textContent).not.toContain('Who can see this project');
  });
});
