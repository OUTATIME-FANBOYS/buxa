'use client';

import { useState, useTransition } from 'react';
import { Checkbox } from '@/components/atoms';
import { setAssistantAction } from '@/actions/assistant';

/** The camp switch and the two role switches. A refused save puts the box back and says why. */
export function AssistantSettingsForm({
  enabled,
  roles,
  isOwner,
}: {
  enabled: boolean;
  roles: { admins: boolean; teachers: boolean };
  isOwner: boolean;
}) {
  const [state, setState] = useState({ enabled, ...roles });
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save(next: typeof state, input: Parameters<typeof setAssistantAction>[0]) {
    const before = state;
    setState(next);
    setMessage(null);
    startTransition(async () => {
      const result = await setAssistantAction(input);
      if (!result.ok) {
        setState(before);
        setMessage(result.message);
      }
    });
  }
  const role = (key: 'admins' | 'teachers', on: boolean) => {
    const next = { ...state, [key]: on };
    save(next, { roles: { admins: next.admins, teachers: next.teachers } });
  };

  return (
    <div className="stack">
      <Checkbox
        isSelected={state.enabled}
        isDisabled={pending || !isOwner}
        onChange={on => save({ ...state, enabled: on }, { enabled: on })}
      >
        Assistant on for this camp{isOwner ? '' : ' (only the owner can change this)'}
      </Checkbox>
      <h2>Who can use it</h2>
      <Checkbox isSelected={state.admins} isDisabled={pending} onChange={on => role('admins', on)}>
        Admins
      </Checkbox>
      <Checkbox isSelected={state.teachers} isDisabled={pending} onChange={on => role('teachers', on)}>
        Teachers and staff
      </Checkbox>
      <Checkbox isSelected={false} isDisabled>
        Parents (not available yet)
      </Checkbox>
      {message && (
        <p role="alert" className="assistant-error">
          {message}
        </p>
      )}
    </div>
  );
}
