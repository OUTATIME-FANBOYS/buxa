'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { Button, type ButtonProps } from '@/components/elements';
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
}

/** A form dialog: the shell is FormPopUp. The content is the form, which is given the api. `pending` and `onClose` are the component's. */
export type DialogActionFormShell = { shell: 'form' } & Omit<FormPopUpProps, 'pending' | 'onCancel' | 'children'>;

/** A confirmation: the shell is ConfirmDialog. The content is its body, and `onConfirm` runs when the action is pressed. */
export type DialogActionConfirmShell = { shell: 'confirm'; onConfirm: (api: DialogActionApi) => void } & Omit<
  ConfirmDialogProps,
  'pending' | 'onCancel' | 'body' | 'onConfirm' | 'formId' | 'formAction'
>;

export type DialogActionButtonProps = {
  trigger: DialogActionTrigger;
  /** Opens the pop-up on first render (for example from an address such as ?add=person). */
  initialOpen?: boolean;
  /** Runs after the pop-up closes, whether by Cancel or by a success. */
  onClose?: () => void;
  /** The dialog's content, given the api to close, succeed or report pending. */
  children: (api: DialogActionApi) => ReactNode;
} & (DialogActionFormShell | DialogActionConfirmShell);

/**
 * The one trigger-and-dialog for an action. It owns the open state, the pending state the content reports, and the success path
 * (a toast, then a close). The caller supplies the trigger, the shell (FormPopUp or ConfirmDialog) and the content.
 */
export function DialogActionButton({
  trigger,
  initialOpen = false,
  onClose,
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
  const api: DialogActionApi = { close, succeed, setPending };

  const openDialog = () => setOpen(true);

  return (
    <>
      <Button {...trigger} type="button" aria-haspopup="dialog" onClick={openDialog} />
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
    </>
  );
}
