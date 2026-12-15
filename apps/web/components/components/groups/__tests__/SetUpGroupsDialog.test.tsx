// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiProvider } from '@buxa/middleware/providers/providers';
import { ConfirmDialog } from '@/components/components';
import { SetUpGroupsButton } from '../SetUpGroupsDialog';

vi.mock('@/actions/groups', () => ({
  setUpGroupsAction: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SESSION_ID = '11111111-1111-4111-8111-111111111111';

let mounted: { root: Root; container: HTMLElement } | null = null;

afterEach(() => {
  if (mounted) {
    act(() => {
      mounted?.root.unmount();
    });
    mounted.container.remove();
    mounted = null;
  }
});

function mount() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <UiProvider Dialog={ConfirmDialog}>
        <SetUpGroupsButton sessionId={SESSION_ID} roomNames={['Lake Cabin']} />
      </UiProvider>,
    );
  });
  mounted = { root, container };

  return container;
}

function buttonWithText(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === text);
  if (!found) {
    throw new Error(`no button "${text}"`);
  }

  return found;
}

describe('the set-up groups dialog', () => {
  it('starts with one group row, and the submit label counts the rows', () => {
    mount();
    act(() => {
      buttonWithText('Set up groups').click();
    });

    expect(document.body.textContent).toContain('Group 1');
    expect(document.body.textContent).not.toContain('Group 2');
    expect(buttonWithText('Create 1 group')).toBeTruthy();
  });

  it('adds a row on Add another group and counts both on the submit label', () => {
    mount();
    act(() => {
      buttonWithText('Set up groups').click();
    });
    act(() => {
      buttonWithText('Add another group').click();
    });

    expect(document.body.textContent).toContain('Group 2');
    expect(buttonWithText('Create 2 groups')).toBeTruthy();
  });

  it('removes a row from the list with its remove action', () => {
    mount();
    act(() => {
      buttonWithText('Set up groups').click();
    });
    act(() => {
      buttonWithText('Add another group').click();
    });
    act(() => {
      buttonWithText('Remove group 2').click();
    });

    expect(buttonWithText('Create 1 group')).toBeTruthy();
  });
});
