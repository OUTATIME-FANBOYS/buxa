'use client';

import { useActionState, useEffect, useState } from 'react';
import type { Group, Room } from '@buxa/contracts';
import {
  fieldError,
  idle,
  ratioPersonIds,
  refusedPersonIds,
  type ActionState,
  type PlacementCheck,
  type PlacementPreviewState,
} from '@buxa/shared';
import { groupsPath } from '@buxa/shared/config/routes';
import { assignAction, previewPlacementAction } from '@/actions/groups';
import { FormPopUp } from '@/components/components';
import { Button, HiddenField, Icon, Select } from '@/components/atoms';
import { Pill } from '@/components/elements';
import { TAG } from '@/components/elements/tag';
import { PersonPicker, type PersonOption } from './PersonPicker';

const FORM_ID = 'place-form';

export interface PersonChoice {
  id: string;
  name: string;
}

/** The people who can be placed (campers and staff), and the groups and rooms they can go into. */
export interface AssignChoices {
  sessionId: string;
  campers: readonly PersonChoice[];
  staff: readonly PersonChoice[];
  groups: readonly Group[];
  rooms: readonly Room[];
}

/**
 * The Place dialog: one or more people, a group and a room. Each person's role comes from their record, so there is no role field:
 * campers are placed as campers, staff as staff. The groups offered are the ones whose age range fits every camper chosen, with the
 * suggested one tagged Best fit. Each group shows how full it is. The room starts at the room the group last used. The checks under
 * the fields are the server's dry run of the same rule the placement runs, so they say what will happen before anyone is placed.
 * A ratio refusal asks an admin for a reason in the dialog; other people see the refusal and nothing to override. A partial result
 * stays open with the people who were not placed still chosen. PlaceButton opens it.
 */
export function AssignPopUp({
  choices,
  presetPersonId,
  onCancel,
  onDone,
}: {
  choices: AssignChoices;
  /** A camper chosen before the dialog opens (from a row's Place button). Still editable in the dialog. */
  presetPersonId?: string;
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [state, formAction, pending] = useActionState(assignAction, idle);
  const [personIds, setPersonIds] = useState<string[]>(presetPersonId ? [presetPersonId] : []);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<PlacementPreviewState | null>(null);

  const campers = new Set(choices.campers.map(c => c.id));
  const people: PersonOption[] = [
    ...choices.campers.map(c => ({ ...c, group: 'Campers' })),
    ...choices.staff.map(s => ({ ...s, group: 'Staff' })),
  ];
  const noGroups = choices.groups.length === 0;

  // The dry run: runs whenever the people, group or room change. A stale answer (the choice moved on) is dropped.
  useEffect(() => {
    let current = true;
    previewPlacementAction({ sessionId: choices.sessionId, personIds, groupId, roomId }).then(
      result => {
        if (current) {
          setPreview(result);
        }
      },
      () => {
        if (current) {
          setPreview({ ok: false, message: 'Could not check this placement. Try again.' });
        }
      },
    );

    return () => {
      current = false;
    };
  }, [choices.sessionId, personIds, groupId, roomId]);

  useEffect(() => {
    if (state.status === 'success') {
      onDone(state.message ?? 'Placed.');
    }
  }, [state, onDone]);

  // After a partial result only the people who were not placed stay chosen; the rest are placed and must not be posted again.
  useEffect(() => {
    if (state.status !== 'error') {
      return;
    }
    const refused = refusedPersonIds(state.fieldErrors);
    if (refused.length > 0) {
      setPersonIds(refused);
    }
  }, [state]);

  const fitIds = preview?.ok ? preview.fitGroupIds : null;
  // Until someone is chosen every group would fit, so none is offered yet.
  const offered = personIds.length === 0 ? [] : choices.groups.filter(g => fitIds?.includes(g.id));
  const suggested = bestFit(offered);
  const checks = preview?.ok ? preview.checks : null;
  const ratioIds = new Set([
    ...(checks ?? []).filter(c => c.kind === 'ratio').map(c => c.personId),
    ...ratioPersonIds(state.status === 'error' ? state.fieldErrors : undefined),
  ]);
  const needsReason = preview?.ok === true && preview.canOverride && ratioIds.size > 0;
  const title = titleFor(personIds, campers);

  // A group the server no longer lists for these campers is cleared, so the form cannot post a group that does not fit.
  useEffect(() => {
    if (fitIds && groupId !== null && !fitIds.includes(groupId)) {
      setGroupId(null);
    }
  }, [fitIds, groupId]);

  const chooseGroup = (group: Group) => {
    setGroupId(group.id);
    // The room this group used last, when it has one: the dialog starts there, and the room select can change it.
    if (group.lastRoomId !== null) {
      setRoomId(group.lastRoomId);
    }
  };

  return (
    <FormPopUp
      title={title}
      intro="Pick a group and check the room. The checks below run before anyone is placed."
      formId={FORM_ID}
      submitLabel={submitLabelFor(personIds, campers)}
      pendingLabel="Placing..."
      submitIcon="user-plus"
      pending={pending}
      submitDisabled={
        noGroups ||
        personIds.length === 0 ||
        groupId === null ||
        roomId === null ||
        (needsReason && reason.trim() === '')
      }
      onCancel={onCancel}
    >
      <form id={FORM_ID} action={formAction} className="stack">
        <HiddenField name="sessionId" value={choices.sessionId} />
        {personIds.map(id => (
          <HiddenField key={id} name="personId" value={id} />
        ))}

        {noGroups ? (
          <div className="stack">
            <p className="muted">There are no groups in this session yet. Set up a group before placing anyone.</p>
            <div>
              <Button variant="primary" href={groupsPath(choices.sessionId)} icon="users">
                Set up groups
              </Button>
            </div>
          </div>
        ) : (
          <>
            <PersonPicker
              label="People"
              people={people}
              chosen={personIds}
              error={fieldError(state, 'personId')}
              onChange={setPersonIds}
            />
            <GroupChoice
              offered={offered}
              suggestedId={suggested?.id ?? null}
              chosenId={groupId}
              unchecked={fitIds === null}
              hasPeople={personIds.length > 0}
              error={fieldError(state, 'groupId')}
              onChoose={chooseGroup}
            />
            <Select
              label="Room"
              name="roomId"
              isRequired
              value={roomId}
              error={fieldError(state, 'roomId')}
              placeholder={choices.rooms.length === 0 ? 'No rooms yet' : 'Choose a room'}
              isDisabled={choices.rooms.length === 0}
              options={choices.rooms.map(r => ({
                value: r.id,
                label: `${r.name}, ${r.location} (${r.campers}/${r.capacity} campers)`,
              }))}
              onChange={setRoomId}
            />
            {preview !== null && !preview.ok && (
              <p className="field-error" role="alert">
                {preview.message}
              </p>
            )}
            {checks !== null && <PlacementChecks checks={checks} />}
            {needsReason && (
              <label className="field buxa:grid buxa:gap-[6px] buxa:content-start">
                <span className="field-label buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:text-[var(--text-2)]">
                  Reason for the staff ratio override
                  <span className="field-required" aria-hidden="true">
                    {' *'}
                  </span>
                </span>
                <textarea
                  name="overrideReason"
                  rows={3}
                  required
                  maxLength={500}
                  value={reason}
                  onChange={event => setReason(event.target.value)}
                  aria-describedby="override-hint"
                />
                <span
                  id="override-hint"
                  className="field-hint buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-3)]"
                >
                  Say why the ratio can be broken, for example a staff member is on the way. It is kept in the audit
                  log.
                </span>
              </label>
            )}
            <FormRefusal state={state} />
            <p className="muted placement-dialog__note">
              If a check fails, the dialog shows which one and asks for an override reason, only for that person.
              Overrides are audited.
            </p>
          </>
        )}
      </form>
    </FormPopUp>
  );
}

/** The title: how many people, and whether they are campers or a mix with staff. */
function titleFor(personIds: readonly string[], campers: ReadonlySet<string>): string {
  if (personIds.length === 0) {
    return 'Place people';
  }
  const allCampers = personIds.every(id => campers.has(id));
  const noun = allCampers ? 'camper' : 'person';

  return `Place ${personIds.length} ${personIds.length === 1 ? noun : `${noun === 'camper' ? 'campers' : 'people'}`}`;
}

/** The submit label: "Place 3 campers", "Place 1 camper", or plain "Place" before anyone is chosen. */
function submitLabelFor(personIds: readonly string[], campers: ReadonlySet<string>): string {
  if (personIds.length === 0) {
    return 'Place';
  }
  const allCampers = personIds.every(id => campers.has(id));
  if (personIds.length === 1) {
    return allCampers ? 'Place 1 camper' : 'Place 1 person';
  }

  return `Place ${personIds.length} ${allCampers ? 'campers' : 'people'}`;
}

/**
 * The group the dialog suggests: among the groups that fit, the one with the most room left (capacity less campers), and only when it
 * has some. Ties keep the order the groups are listed in.
 */
function bestFit(groups: readonly Group[]): Group | null {
  let best: Group | null = null;
  for (const group of groups) {
    const space = group.capacity - group.campers;
    if (space > 0 && (best === null || space > best.capacity - best.campers)) {
      best = group;
    }
  }

  return best;
}

/** The groups that fit, as a choice: each shows how full it is in a neutral tag, and the suggested one a Best fit tag. */
function GroupChoice({
  offered,
  suggestedId,
  chosenId,
  unchecked,
  hasPeople,
  error,
  onChoose,
}: {
  offered: readonly Group[];
  suggestedId: string | null;
  chosenId: string | null;
  unchecked: boolean;
  hasPeople: boolean;
  error?: string;
  onChoose: (group: Group) => void;
}) {
  const emptyText = unchecked
    ? 'Checking the groups...'
    : !hasPeople
      ? 'Choose people to see the groups their ages fit.'
      : 'No group fits the ages of the people chosen.';

  return (
    <fieldset className="stack buxa:min-w-0 buxa:border-0 buxa:p-0 buxa:m-0">
      <legend className="field-label buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:text-[var(--text-2)]">
        Group
        <span className="field-required" aria-hidden="true">
          {' *'}
        </span>
      </legend>
      {offered.length === 0 ? (
        <p className="muted">{emptyText}</p>
      ) : (
        <ul className="stack buxa:list-none buxa:p-0 buxa:m-0">
          {offered.map(group => (
            <li key={group.id}>
              <label className={`group-option${chosenId === group.id ? ' group-option--chosen' : ''}`}>
                <input
                  type="radio"
                  name="groupId"
                  value={group.id}
                  checked={chosenId === group.id}
                  onChange={() => onChoose(group)}
                  required
                />
                <span>{group.name}</span>
                <span className={TAG}>
                  {group.campers} of {group.capacity}
                </span>
                {group.id === suggestedId && (
                  <Pill tone="ok" size="sm" dot={false}>
                    Best fit
                  </Pill>
                )}
              </label>
            </li>
          ))}
        </ul>
      )}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

const CHECK_TITLES = [
  { kind: 'age', label: 'Age fits' },
  { kind: 'space', label: 'Space in the group' },
  { kind: 'ratio', label: 'Staff ratio' },
  { kind: 'room', label: 'Room' },
  { kind: 'other', label: 'Other' },
] as const;

/** The checks for the chosen group and room. A check with no one failing it shows a green tick; the ratio shows an amber tag. */
export function PlacementChecks({ checks }: { checks: readonly PlacementCheck[] }) {
  return (
    <ul className="stack buxa:list-none buxa:p-0 buxa:m-0" aria-label="Checks for this placement">
      {CHECK_TITLES.map(({ kind, label }) => {
        const failing = checks.filter(c => c.kind === kind);
        if (failing.length === 0 && (kind === 'room' || kind === 'other')) {
          return null;
        }

        return (
          <li key={kind} className="buxa:flex buxa:flex-wrap buxa:items-center buxa:gap-[var(--s2)]">
            {failing.length === 0 ? (
              <>
                <Icon name="check" size={16} className="buxa:text-[var(--ok-ink)]" />
                <span>{label}</span>
              </>
            ) : kind === 'ratio' ? (
              <>
                <Pill tone="warn" size="sm" dot={false}>
                  At the limit
                </Pill>
                <span>
                  {label}: {failing.map(c => c.name).join(', ')}
                </span>
              </>
            ) : (
              <span className="field-error">
                {label}: {failing.map(c => `${c.name} (${c.message})`).join('; ')}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A refusal the form cannot pin to one field: small text under the form, announced politely. A ratio refusal shows as its check
 * and the override field, so it is not repeated here.
 */
export function FormRefusal({ state }: { state: ActionState }) {
  if (state.status !== 'error') {
    return null;
  }

  return (
    <p className="field-error" aria-live="polite">
      {state.message}
    </p>
  );
}
