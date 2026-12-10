'use client';

import { useActionState, useCallback, useEffect, useState, type ReactNode } from 'react';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { idle, type ActionState } from '@buxa/shared';
import { Button, type ButtonProps } from '@/components/atoms';
import { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog';
import { FormPopUp, type FormPopUpProps } from './FormPopUp';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** The trigger is the app's Button. Its text is the children (or the icon alone, with `iconOnly`). The component sets its type and its dialog attributes. */
export type DialogActionTrigger = DistributiveOmit<ButtonProps, 'onClick' | 'type' | 'aria-haspopup'>;

/** What the dialog's content gets: close it, report a save in flight, or report a success (toast, then close). */
export interface DialogActionApi {
  /** Closes the pop-up without a save: Cancel, Escape and the close button all come here. */
  close: () => void;
  /** A success: toasts the server's message when one is given, then closes the pop-up. */
  succeed: (message?: string) => void;
  /** Reports a save in flight. The shell's submit button shows its pending label while it is true. */
  setPending: (pending: boolean) => void;
  /** The server action's last result, for the body to show a refusal. Idle for the form and confirm shells. */
  state: ActionState;
}

/** A form dialog: the shell is FormPopUp. The content is the form, which is given the api. `pending` and `onClose` are the component's. */
export type DialogActionFormShell = { shell: 'form' } & Omit<FormPopUpProps, 'pending' | 'onCancel' | 'children'>;

/** A confirmation: the shell is ConfirmDialog. The content is its body, and `onConfirm` runs when the action is pressed. */
export type DialogActionConfirmShell = { shell: 'confirm'; onConfirm: (api: DialogActionApi) => void } & Omit<
  ConfirmDialogProps,
  'pending' | 'onCancel' | 'body' | 'onConfirm' | 'formId' | 'formAction'
>;

/**
 * A confirmation whose action is a Server Action. The dialog owns the action's state: it submits the form to `action`, shows the
 * pending label while it runs, and on success toasts the server's message (or `successMessage`) and closes.
 */
export type DialogActionServerShell = {
  shell: 'server';
  formId: string;
  action: (state: ActionState, formData: FormData) => ActionState | Promise<ActionState>;
  /** The toast on success when the action gives no message of its own. */
  successMessage?: string;
} & Omit<ConfirmDialogProps, 'pending' | 'onCancel' | 'body' | 'onConfirm' | 'formId' | 'formAction'>;

export type DialogActionButtonProps = {
  trigger: DialogActionTrigger;
  /** Opens the pop-up on first render (for example from an address such as ?add=person). */
  initialOpen?: boolean;
  /** Runs after the pop-up closes, whether by Cancel or by a success. */
  onClose?: () => void;
  /** Renders only the dialog, with no trigger of its own: the caller opens it (a menu item), and `initialOpen` starts it open. */
  hideTrigger?: boolean;
  /** The dialog's content, given the api to close, succeed or report pending. */
  children: (api: DialogActionApi) => ReactNode;
} & (DialogActionFormShell | DialogActionConfirmShell | DialogActionServerShell);

/**
 * The one trigger-and-dialog for an action. It owns the open state, the pending state the content reports, and the success path
 * (a toast, then a close). The caller supplies the trigger, the shell (FormPopUp or ConfirmDialog) and the content.
 */
export function DialogActionButton({
  trigger,
  initialOpen = false,
  onClose,
  hideTrigger = false,
  children,
  ...shell
}: DialogActionButtonProps) {
  const [open, setOpen] = useState(initialOpen);
  const [pending, setPending] = useState(false);
  const { toast } = useUi();

  const close = useCallback(() => {
    setOpen(false);
    onClose?.();
  }, [onClose]);
  const succeed = useCallback(
    (message?: string) => {
      if (message !== undefined) {
        toast(message);
      }
      close();
    },
    [toast, close],
  );
  const api: DialogActionApi = { close, succeed, setPending, state: idle };

  const openDialog = () => setOpen(true);

  return (
    <>
      {!hideTrigger && <Button {...trigger} type="button" aria-haspopup="dialog" onClick={openDialog} />}
      {open && shell.shell === 'form' ? (
        <FormPopUp {...shell} pending={pending} onCancel={close}>
          {children(api)}
        </FormPopUp>
      ) : null}
      {open && shell.shell === 'confirm' ? (
        <ConfirmDialog
          {...shell}
          pending={pending}
          onCancel={close}
          onConfirm={() => shell.onConfirm(api)}
          body={children(api)}
        />
      ) : null}
      {open && shell.shell === 'server' ? (
        <ServerActionConfirm {...shell} close={close} succeed={succeed}>
          {children}
        </ServerActionConfirm>
      ) : null}
    </>
  );
}

/** The server-action shell: the action's state lives here, so the pending label and the success path are the same for every action. */
function ServerActionConfirm({
  close,
  succeed,
  children,
  ...shell
}: DialogActionServerShell & {
  close: () => void;
  succeed: (message?: string) => void;
  children: (api: DialogActionApi) => ReactNode;
}) {
  const [state, formAction, pending] = useActionState(shell.action, idle);
  const { successMessage } = shell;
  useEffect(() => {
    if (state.status === 'success') {
      succeed(state.message ?? successMessage);
    }
  }, [state, succeed, successMessage]);

  const api: DialogActionApi = { close, succeed, setPending: () => undefined, state };

  return (
    <ConfirmDialog
      {...shell}
      formId={shell.formId}
      formAction={formAction}
      pending={pending}
      onCancel={close}
      body={children(api)}
    />
  );
}
