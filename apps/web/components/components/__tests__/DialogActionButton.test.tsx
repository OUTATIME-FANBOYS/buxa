// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { requirePresent } from '@buxa/domain';
import type { ActionState } from '@buxa/shared';
import { UiProvider } from '@buxa/middleware/providers/UiProvider';
import { DialogActionButton, type DialogActionApi } from '@/components/components/DialogActionButton';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const NoDialog = () => null;

// The dialog's exit runs for 190ms before it unmounts; wait past it.
const settle = () =>
  act(async () => {
    await new Promise(r => setTimeout(r, 250));
  });
const flush = () =>
  act(async () => {
    await new Promise(r => setTimeout(r, 0));
  });

describe('DialogActionButton', () => {
  let root: Root;
  let host: HTMLDivElement;
  // The api the content received on its last render.
  let api: DialogActionApi | undefined;
  const onClose = vi.fn();

  beforeEach(() => {
    api = undefined;
    onClose.mockReset();
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const renderButton = (initialOpen = false) =>
    act(() =>
      root.render(
        <UiProvider Dialog={NoDialog}>
          <DialogActionButton
            trigger={{ variant: 'primary', icon: 'plus', children: 'Open thing' }}
            shell="form"
            title="Thing"
            formId="thing-form"
            submitLabel="Save thing"
            pendingLabel="Saving thing…"
            submitIcon="plus"
            initialOpen={initialOpen}
            onClose={onClose}
          >
            {current => {
              api = current;

              return <p>Thing body</p>;
            }}
          </DialogActionButton>
        </UiProvider>,
      ),
    );

  const trigger = () =>
    requirePresent(
      Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Open thing'),
      "Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Open thing')",
    );
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const submit = () =>
    requirePresent(
      Array.from(document.querySelectorAll('button')).find(
        b => b.textContent?.includes('Save thing') || b.textContent?.includes('Saving thing'),
      ),
      'the submit button',
    );
  const open = async () => {
    act(() => trigger().click());
    await flush();
  };
  const current = () => requirePresent(api, 'the dialog api');

  it('shows the trigger and no dialog until it is pressed', async () => {
    renderButton();
    expect(trigger()).toBeTruthy();
    expect(dialog()).toBeNull();

    await open();
    expect(dialog()).not.toBeNull();
    expect(dialog()?.textContent).toContain('Thing body');
  });

  it('shows the pending label and disables submit while the content reports a save in flight', async () => {
    renderButton();
    await open();

    act(() => current().setPending(true));
    expect(submit().textContent).toContain('Saving thing');
    expect(submit().disabled).toBe(true);

    act(() => current().setPending(false));
    expect(submit().textContent).toContain('Save thing');
  });

  it('toasts the message and closes on success', async () => {
    renderButton();
    await open();

    act(() => current().succeed('Thing saved.'));
    await settle();

    expect(dialog()).toBeNull();
    expect(document.body.textContent).toContain('Thing saved.');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes without a toast when the success has no message', async () => {
    renderButton();
    await open();

    act(() => current().succeed());
    await settle();

    expect(dialog()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the dialog open when the content reports no success', async () => {
    renderButton();
    await open();

    act(() => current().setPending(true));
    act(() => current().setPending(false));
    await settle();

    expect(dialog()).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on cancel and runs onClose', async () => {
    renderButton();
    await open();

    act(() => current().close());
    await settle();

    expect(dialog()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens on first render when initialOpen is set', async () => {
    renderButton(true);
    await flush();

    expect(dialog()).not.toBeNull();
  });
});

describe('DialogActionButton server shell', () => {
  let root: Root;
  let host: HTMLDivElement;
  let api: DialogActionApi | undefined;

  beforeEach(() => {
    api = undefined;
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const action = vi.fn<(state: ActionState, formData: FormData) => ActionState>(() => ({
    status: 'error',
    message: 'Not allowed.',
  }));

  const renderServer = (succeedWith: ActionState) => {
    action.mockImplementation(() => succeedWith);

    return act(() =>
      root.render(
        <UiProvider Dialog={NoDialog}>
          <DialogActionButton
            trigger={{ variant: 'glass-danger', children: 'Remove thing' }}
            shell="server"
            formId="remove-thing-form"
            action={action}
            successMessage="Thing removed."
            title="Remove thing?"
            variant="danger"
            confirmLabel="Remove"
            pendingLabel="Removing..."
          >
            {current => {
              api = current;

              return <p>Remove the thing</p>;
            }}
          </DialogActionButton>
        </UiProvider>,
      ),
    );
  };

  const submitForm = async () => {
    const form = requirePresent(document.querySelector<HTMLFormElement>('#remove-thing-form'), 'the server form');
    await act(async () => {
      form.requestSubmit();
      await new Promise(r => setTimeout(r, 0));
    });
  };
  const trigger = () =>
    requirePresent(
      Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Remove thing'),
      'the trigger',
    );

  it('submits the form to the action and shows a refusal in the body', async () => {
    renderServer({ status: 'error', message: 'Not allowed.' });
    act(() => trigger().click());
    await act(async () => {
      await new Promise(r => setTimeout(r, 0));
    });

    await submitForm();

    expect(action).toHaveBeenCalledTimes(1);
    expect(requirePresent(api, 'the api').state).toEqual({ status: 'error', message: 'Not allowed.' });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('closes on success and toasts the shell success message when the action gives none', async () => {
    renderServer({ status: 'success' });
    act(() => trigger().click());
    await act(async () => {
      await new Promise(r => setTimeout(r, 0));
    });

    await submitForm();
    await act(async () => {
      await new Promise(r => setTimeout(r, 250));
    });

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.textContent).toContain('Thing removed.');
  });
});
