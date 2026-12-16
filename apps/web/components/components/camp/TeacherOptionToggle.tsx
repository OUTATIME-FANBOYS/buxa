'use client';

import { useState, useTransition } from 'react';
import type { MemberOption } from '@buxa/domain';
import { Checkbox } from '@/components/atoms';
import { setMemberOptionAction } from '@/actions/members';

/**
 * One teacher option switch (check-in, or project boards) for one teacher. It shows the new state at once and saves; a refused save puts
 * the box back and says why. The server checks members:set_options again, so this only shows what the server would accept.
 */
export function TeacherOptionToggle({
  userId,
  option,
  label,
  firstName,
  on,
}: {
  userId: string;
  option: MemberOption;
  label: string;
  firstName: string;
  on: boolean;
}) {
  const [checked, setChecked] = useState(on);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="stack">
      <Checkbox
        isSelected={checked}
        isDisabled={pending}
        onChange={next => {
          setChecked(next);
          setMessage(null);
          startTransition(async () => {
            const state = await setMemberOptionAction({ userId, option, enabled: next });
            if (state.status === 'error') {
              setChecked(!next);
              setMessage(state.message);
            }
          });
        }}
      >
        <span className="sr-only">
          {label}, for {firstName}
        </span>
      </Checkbox>
      {message && (
        <span role="alert" className="muted">
          {message}
        </span>
      )}
    </div>
  );
}
