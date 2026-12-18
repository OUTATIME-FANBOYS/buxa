'use client';

import { useActionState, useEffect, useTransition } from 'react';
import type { Member } from '@buxa/contracts';
import { ORG_ACCESS, type OrgAccess } from '@buxa/domain';
import { ROLE_LABEL, expiryDay, fmt, idle, type ActionState } from '@buxa/shared';
import { changeMemberRoleAction, setMemberExpiryAction } from '@/actions/camp';
import { Icon } from '@/components/atoms';
import { Menu, type MenuItem } from '@/components/components/shared/Menu';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { firstNameOf } from '@buxa/shared/names';

/** What each access level allows, in one line. Shown under the name in the role menu, so the choice explains itself. */
const ROLE_DESCRIPTION: Record<OrgAccess, string> = {
  owner: 'Everything, including deleting the camp and handing over ownership',
  admin: 'Manage people, team access and camp settings',
  staff: 'Run sessions, attendance, registration and tasks',
  viewer: 'Read-only. Instructors see only their own classes',
};

/**
 * The role menu shown in Team access while Manage access is on. It looks like the Share menu in a project: the current role, a
 * chevron, and a checked list of choices with what each allows. Picking one saves it at once. The server checks the rules; a refused
 * change keeps the old role and says why under the menu.
 */
export function RoleControl({ member, isYou }: { member: Member; isYou: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(changeMemberRoleAction, idle);
  const [, startTransition] = useTransition();
  const { toast } = useUi();

  useEffect(() => {
    if (state.status === 'success' && state.message) {
      toast(state.message);
    }
  }, [state, toast]);

  const current = ROLE_LABEL[member.role];

  // You cannot change your own role, so it is shown as text, not a menu.
  if (isYou) {
    return <span className="muted">{current}</span>;
  }

  const choose = (role: OrgAccess) => {
    if (role === member.role) {
      return;
    }
    const form = new FormData();
    form.set('userId', member.id);
    form.set('role', role);
    startTransition(() => action(form));
  };

  const items: MenuItem[] = ORG_ACCESS.map(access => ({
    label: ROLE_LABEL[access.key],
    description: ROLE_DESCRIPTION[access.key],
    checked: access.key === member.role,
    onSelect: () => choose(access.key),
  }));

  return (
    <div className="buxa:grid buxa:justify-items-start buxa:gap-1">
      <Menu
        label={`Role for ${firstNameOf(member.name)}`}
        iconOnly={false}
        triggerVariant="glass"
        triggerSize="sm"
        align="start"
        items={items}
        trigger={
          <>
            {pending ? 'Saving…' : current}
            <Icon name="down" size={13} />
          </>
        }
      />
      {state.status === 'error' && (
        <span role="alert" className="field-error">
          {state.message}
        </span>
      )}
    </div>
  );
}

/** A day `days` from today, in the browser's own calendar, as the YYYY-MM-DD the expiry action takes. */
export function dayFromToday(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const two = (n: number) => String(n).padStart(2, '0');

  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/**
 * Saves when one person's access ends. `save('clear')` makes it open-ended; `save('set', day)` ends it on that day (YYYY-MM-DD). The
 * server checks members:change_role for each change and toasts the result here, so the menu and the edit panel share one path.
 */
export function useMemberExpiry(member: Member) {
  const [state, action, pending] = useActionState<ActionState, FormData>(setMemberExpiryAction, idle);
  const [, startTransition] = useTransition();
  const { toast } = useUi();

  useEffect(() => {
    if (state.status === 'success' && state.message) {
      toast(state.message);
    }
  }, [state, toast]);

  const save = (intent: 'set' | 'clear', expiresOn?: string) => {
    const form = new FormData();
    form.set('userId', member.id);
    form.set('intent', intent);
    if (expiresOn) {
      form.set('expiresOn', expiresOn);
    }
    startTransition(() => action(form));
  };

  return { save, pending, state };
}

/**
 * When a person's access ends, set from one menu in Team access while Manage access is on: Never or a preset saves at once, and
 * "Pick a date…" opens the edit panel on its date field. While that choice is open the menu reads "Pick a date".
 */
export function ExpiryControl({
  member,
  isYou,
  picking,
  onPickDate,
}: {
  member: Member;
  isYou: boolean;
  picking: boolean;
  onPickDate: () => void;
}) {
  const { save, pending, state } = useMemberExpiry(member);
  const ends = member.expiresAt ? fmt(expiryDay(member.expiresAt), true) : 'Never';

  if (isYou) {
    return <span className="muted">{ends}</span>;
  }

  const items: MenuItem[] = [
    { label: 'Never', checked: !picking && !member.expiresAt, onSelect: () => save('clear') },
    { label: 'In 30 days', onSelect: () => save('set', dayFromToday(30)) },
    { label: 'In 90 days', onSelect: () => save('set', dayFromToday(90)) },
    { label: 'Pick a date…', checked: picking, onSelect: onPickDate },
  ];

  return (
    <div className="buxa:grid buxa:justify-items-start buxa:gap-1">
      <Menu
        label={`Access ends for ${firstNameOf(member.name)}`}
        iconOnly={false}
        triggerVariant="glass"
        triggerSize="sm"
        align="start"
        items={items}
        trigger={
          <>
            {pending ? 'Saving…' : picking ? 'Pick a date' : ends}
            <Icon name="down" size={13} />
          </>
        }
      />
      {state.status === 'error' && (
        <span role="alert" className="field-error">
          {state.message}
        </span>
      )}
    </div>
  );
}
