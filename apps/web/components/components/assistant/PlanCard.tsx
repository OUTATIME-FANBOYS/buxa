'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { PlanCheck, PlanInput, PlanMissing } from '@buxa/contracts';
import type { ConfirmPlanOutcome, PlanView } from '@buxa/server/assistant';
import { Button, Select, TextField } from '@/components/atoms';
import { Tag } from '@/components/elements';
import { Dialog } from '@/components/components/shared';
import { confirmPlanAction, discardPlanAction, undoPlanAction } from '@/actions/assistant';
import { sessionPath } from '@/config/routes';
import { agesLabel, scheduleLabel } from './planLabels';

type Created = Extract<ConfirmPlanOutcome, { kind: 'created' }>;

const NUMBER = (value: string): number | undefined => (/^\d+$/.test(value.trim()) ? Number(value) : undefined);
const UNASSIGNED = 'none';

const classCount = (count: number): string => `${count} ${count === 1 ? 'class' : 'classes'}`;
/** " and 2 classes", or nothing for a session on its own. */
const andClasses = (count: number): string => (count === 0 ? '' : ` and ${classCount(count)}`);

/** One draft in the chat: what would be created, what is missing, and the way to review it. Nothing is saved from this card. */
export function PlanCard({ plan, replaced = false }: { plan: PlanView; replaced?: boolean }) {
  const [input, setInput] = useState<PlanInput>(plan.input);
  const [checks, setChecks] = useState<PlanCheck[]>(plan.checks);
  const [missing, setMissing] = useState<PlanMissing[]>(plan.missing);
  const [skipped, setSkipped] = useState<number[]>([]);
  const [reviewing, setReviewing] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [closed, setClosed] = useState<string | null>(null);

  if (created) {
    return <CreatedCard draftId={plan.draftId} created={created} />;
  }
  if (closed || replaced) {
    return <p className="muted">{closed ?? 'Replaced by a newer draft.'}</p>;
  }

  const setClass = (index: number, patch: Partial<PlanInput['classes'][number]>) =>
    setInput(now => ({ ...now, classes: now.classes.map((c, i) => (i === index ? { ...c, ...patch } : c)) }));
  // One question at a time: the first class that has no instructor and was not left unassigned.
  const ask = input.classes.findIndex((c, i) => !c.instructorId && !skipped.includes(i));

  return (
    <section className="assistant-card" aria-label={`Draft: ${input.name ?? 'new session'}`}>
      <div className="row">
        <Tag tone="accent">Draft</Tag>
        <Tag tone="warning">Not created yet</Tag>
      </div>
      <h3>{input.name ?? 'Untitled session'}</h3>
      <div className="row">
        <Tag>
          {input.startDate ?? '?'} to {input.endDate ?? '?'}
        </Tag>
        <Tag>{agesLabel(input)}</Tag>
        <Tag>{input.classes.length === 0 ? 'No classes yet' : classCount(input.classes.length)}</Tag>
      </div>
      {input.classes.map((c, index) => {
        const blocked = checks.some(check => check.classIndex === index && check.status === 'blocker');

        return (
          <div className="assistant-class" key={index}>
            <strong>{c.name ?? `Class ${index + 1}`}</strong>
            <span className="muted">
              {scheduleLabel(c)} · {c.room ?? 'Room not set'} · {c.places ?? '?'} places
            </span>
            <span className="muted">
              {plan.instructors.find(i => i.id === c.instructorId)?.name ?? 'No instructor'}
            </span>
            {blocked ? (
              <Tag tone="danger">Needs a change</Tag>
            ) : c.instructorId ? (
              <Tag tone="success">No clashes</Tag>
            ) : (
              <Tag tone="warning">Needs instructor</Tag>
            )}
          </div>
        );
      })}
      {ask >= 0 && plan.instructors.length > 0 && (
        <div className="assistant-ask">
          <p>Who teaches {input.classes[ask]?.name ?? `class ${ask + 1}`}?</p>
          <div className="row">
            {plan.instructors.slice(0, 6).map(person => (
              <Button
                key={person.id}
                type="button"
                size="sm"
                onClick={() => setClass(ask, { instructorId: person.id })}
              >
                {person.name}
              </Button>
            ))}
            <Button type="button" size="sm" variant="ghost" onClick={() => setSkipped(now => [...now, ask])}>
              Leave unassigned
            </Button>
          </div>
        </div>
      )}
      <div className="row">
        <Button type="button" variant="primary" size="sm" onClick={() => setReviewing(true)}>
          Review and create
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            void discardPlanAction(plan.draftId).then(result =>
              setClosed(result.kind === 'done' ? 'Draft discarded.' : 'This draft was already decided.'),
            );
          }}
        >
          Discard
        </Button>
      </div>
      {reviewing && (
        <ReviewDialog
          plan={plan}
          input={input}
          checks={checks}
          missing={missing}
          onChange={setInput}
          onClose={() => setReviewing(false)}
          onBlocked={(nextChecks, nextMissing) => {
            setChecks(nextChecks);
            setMissing(nextMissing);
          }}
          onCreated={setCreated}
        />
      )}
    </section>
  );
}

function ReviewDialog({
  plan,
  input,
  checks,
  missing,
  onChange,
  onClose,
  onBlocked,
  onCreated,
}: {
  plan: PlanView;
  input: PlanInput;
  checks: PlanCheck[];
  missing: PlanMissing[];
  onChange: (input: PlanInput) => void;
  onClose: () => void;
  onBlocked: (checks: PlanCheck[], missing: PlanMissing[]) => void;
  onCreated: (created: Created) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // A change makes the old blockers out of date, so the button comes back and the server checks again.
  const [edited, setEdited] = useState(false);
  const change = (next: PlanInput) => {
    setEdited(true);
    onChange(next);
  };
  const setClass = (index: number, patch: Partial<PlanInput['classes'][number]>) =>
    change({ ...input, classes: input.classes.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
  const blocked = !edited && checks.some(c => c.status === 'blocker');
  const count = input.classes.length;

  async function create() {
    setBusy(true);
    setMessage(null);
    const result = await confirmPlanAction(plan.draftId, input);
    setBusy(false);
    if (result.kind === 'created') {
      onClose();
      onCreated(result);
    } else if (result.kind === 'blocked') {
      setEdited(false);
      onBlocked(result.checks, result.missing);
    } else if (result.kind === 'expired') {
      setMessage('This draft expired. Ask the assistant again.');
    } else {
      setMessage(result.kind === 'refused' ? result.message : 'This draft could not be found.');
    }
  }

  return (
    <Dialog
      wide
      title={`Review: ${input.name ?? 'new session'}${andClasses(count)}`}
      onClose={onClose}
      footer={
        <>
          <Button type="button" onClick={onClose}>
            Back to chat
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={busy || blocked}
            data-assistant-busy={busy || undefined}
            onClick={() => void create()}
          >
            {busy ? 'Creating…' : `Create session${andClasses(count)}`}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="muted">Prepared by the assistant. Nothing is saved until you create it.</p>
        <div className="row">
          <Tag tone="accent">Drafted by assistant</Tag>
        </div>
        <TextField label="Session name" value={input.name ?? ''} onChange={name => change({ ...input, name })} />
        <div className="assistant-fields">
          <TextField
            label="First day (YYYY-MM-DD)"
            value={input.startDate ?? ''}
            onChange={startDate => change({ ...input, startDate })}
          />
          <TextField
            label="Last day (YYYY-MM-DD)"
            value={input.endDate ?? ''}
            onChange={endDate => change({ ...input, endDate })}
          />
          <TextField
            label="Youngest age"
            inputMode="numeric"
            value={input.ageMin?.toString() ?? ''}
            onChange={v => change({ ...input, ageMin: NUMBER(v) })}
          />
          <TextField
            label="Oldest age"
            inputMode="numeric"
            value={input.ageMax?.toString() ?? ''}
            onChange={v => change({ ...input, ageMax: NUMBER(v) })}
          />
        </div>
        {input.classes.map((c, index) => (
          <fieldset className="assistant-class" key={index}>
            <legend>{c.name ?? `Class ${index + 1}`}</legend>
            <span className="muted">{scheduleLabel(c)}</span>
            <div className="assistant-fields">
              <TextField label="Name" value={c.name ?? ''} onChange={name => setClass(index, { name })} />
              <TextField label="Room" value={c.room ?? ''} onChange={room => setClass(index, { room })} />
              <TextField
                label="Starts (HH:MM)"
                value={c.startTime ?? ''}
                onChange={startTime => setClass(index, { startTime })}
              />
              <TextField
                label="Ends (HH:MM)"
                value={c.endTime ?? ''}
                onChange={endTime => setClass(index, { endTime })}
              />
              <TextField
                label="Places"
                inputMode="numeric"
                value={c.places?.toString() ?? ''}
                onChange={v => setClass(index, { places: NUMBER(v) })}
              />
              <Select
                label="Instructor"
                value={c.instructorId ?? UNASSIGNED}
                options={[
                  { value: UNASSIGNED, label: 'Leave unassigned' },
                  ...plan.instructors.map(i => ({ value: i.id, label: i.name })),
                ]}
                onChange={id =>
                  setClass(index, {
                    instructorId: id && id !== UNASSIGNED ? id : undefined,
                    instructor: undefined,
                  })
                }
              />
            </div>
          </fieldset>
        ))}
        <div>
          <h3>Checks</h3>
          {edited ? (
            <p className="muted">Your changes are checked again when you create.</p>
          ) : (
            <ul className="assistant-checks">
              {checks.map((check, i) => (
                <li key={i}>
                  <Tag tone={check.status === 'ok' ? 'success' : check.status === 'warning' ? 'warning' : 'danger'}>
                    {check.status === 'ok' ? 'OK' : check.status === 'warning' ? 'Check' : 'Blocked'}
                  </Tag>
                  <span>{check.message}</span>
                </li>
              ))}
              {checks.length === 0 && missing.length === 0 && <li>No problems found.</li>}
            </ul>
          )}
        </div>
        {message && (
          <p role="alert" className="assistant-error">
            {message}
          </p>
        )}
        <p className="muted">
          You will be recorded as the creator, and it uses the same rules as the New session form.
        </p>
      </div>
    </Dialog>
  );
}

export function CreatedCard({ draftId, created }: { draftId: string; created: Created }) {
  const [state, setState] = useState<{ undone: boolean; message: string | null }>({ undone: false, message: null });
  const count = created.classes.length;
  // A reopened chat shows this long after the draft was confirmed.
  const [canUndo] = useState(() => Date.now() < Date.parse(created.undoUntil));

  if (state.undone) {
    return <p className="muted">Undone. {created.sessionName} was removed.</p>;
  }

  return (
    <section className="assistant-card assistant-created" aria-label="Created">
      <div className="row">
        <Tag tone="success">Created</Tag>
      </div>
      <h3>
        Created {created.sessionName}
        {andClasses(count)}
      </h3>
      <ul className="assistant-links">
        <li>
          <Link href={sessionPath(created.sessionId)}>{created.sessionName}</Link>
        </li>
        {created.classes.map(c => (
          <li key={c.id}>
            <Link href={`${sessionPath(created.sessionId)}${c.classId ? `?class=${c.classId}` : ''}`}>{c.name}</Link>
          </li>
        ))}
      </ul>
      {state.message ? (
        <p className="muted">{state.message}</p>
      ) : !canUndo ? null : (
        <p className="muted">
          Undo available for 10 minutes.{' '}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              void undoPlanAction(draftId).then(result =>
                setState(
                  result.kind === 'done'
                    ? { undone: true, message: null }
                    : {
                        undone: false,
                        message: result.kind === 'refused' ? result.message : "Can't be undone.",
                      },
                ),
              );
            }}
          >
            Undo
          </Button>
        </p>
      )}
      <div className="row">
        <Button size="sm" href={sessionPath(created.sessionId)}>
          Set up groups
        </Button>
        <Button size="sm" href={sessionPath(created.sessionId)}>
          Open registration
        </Button>
      </div>
    </section>
  );
}
