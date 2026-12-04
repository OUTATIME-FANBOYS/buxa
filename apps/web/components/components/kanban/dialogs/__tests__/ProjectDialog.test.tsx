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

  it('creates a project with the creator and the people picked, and nobody else', () => {
    const createBoard = (h.store.actions as { createBoard: ReturnType<typeof vi.fn> }).createBoard;
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <ProjectDialog onClose={() => undefined} />
        </UiProvider>,
      ),
    );
    // The name is the first field, before the picker's search box.
    const name = document.querySelector<HTMLInputElement>('input');
    if (!name) {
      throw new Error('no name field');
    }
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(name, 'Lake week');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const [me, ana] = fixturePeople;
    // The creator is a locked chip, never an option, so the dropdown holds only the other people.
    const search = document.querySelector<HTMLInputElement>('input[type="search"]');
    act(() => search?.focus());
    const option = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      o => o.textContent === ana.name,
    );
    expect(Array.from(document.querySelectorAll('[role="option"]')).map(o => o.textContent)).not.toContain(
      fixturePeople[0].name,
    );
    act(() => option?.click());

    act(() => {
      // eslint-disable-next-line @typescript-eslint/non-nullable-type-assertion-style -- Kept: querySelector returns the wider Element, and a plain ! would not narrow it to the type this test calls methods on.
      (document.querySelector('form') as HTMLFormElement).dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });

    // The creator is always a member on the server, so only the people picked are sent.
    expect(createBoard).toHaveBeenCalledWith({
      name: 'Lake week',
      description: '',
      deadline: null,
      memberIds: [ana.id],
    });
  });

  it('keeps the invite section disabled and sends nothing', () => {
    act(() =>
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <ProjectDialog onClose={() => undefined} />
        </UiProvider>,
      ),
    );

    const email = document.querySelector<HTMLInputElement>('input[type="email"]');
    expect(email?.disabled).toBe(true);
    expect(document.body.textContent).toContain('Inviting people from outside the camp is coming soon.');
    const send = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      b => b.textContent?.trim() === 'Send invite',
    );
    expect(send?.disabled).toBe(true);
  });
});
