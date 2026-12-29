'use client';

import { useActionState, useState, useTransition } from 'react';
import type { Member } from '@buxa/contracts';
import { idle, type ActionState } from '@buxa/shared';
import { firstNameOf } from '@buxa/shared/names';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { removeMemberAction } from '@/actions/camp';
import { Button } from '@/components/atoms';

/** Takes one person out of the camp, after a second click to confirm. The server checks who may do it. */
export function RemoveMemberSection({ member }: { member: Member }) {
  const { toast } = useUi();
  // The toast is raised here, not in an effect: the person's row (and this panel) is gone by the next render.
  const [state, action, pending] = useActionState<ActionState, FormData>(async (previous, form) => {
    const result = await removeMemberAction(previous, form);
    if (result.status === 'success' && result.message) {
      toast(result.message);
    }

    return result;
  }, idle);
  const [, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const firstName = firstNameOf(member.name);

  const remove = () => {
    const form = new FormData();
    form.set('userId', member.id);
    startTransition(() => action(form));
  };

  return (
    <section className="buxa:grid buxa:justify-items-start buxa:gap-[var(--s3)]" aria-label="Remove from camp">
      {confirming ? (
        <>
          <p className="buxa:m-0!">
            Remove {member.name} from this camp? They lose access now, leave every project, and their unfinished tasks
            become unassigned. Their record and history stay.
          </p>
          <div className="buxa:flex buxa:gap-[var(--s2)]">
            <Button type="button" size="sm" variant="glass" disabled={pending} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button type="button" size="sm" variant="danger" disabled={pending} onClick={remove}>
              {pending ? 'Removing…' : `Remove ${firstName}`}
            </Button>
          </div>
        </>
      ) : (
        <Button type="button" size="sm" variant="danger-soft" onClick={() => setConfirming(true)}>
          Remove from camp
        </Button>
      )}
      {state.status === 'error' && (
        <span role="alert" className="field-error">
          {state.message}
        </span>
      )}
    </section>
  );
}
