'use client';

import { useState } from 'react';
import type { ChangeView, ItemResult, Run } from '@buxa/server/assistant';
import { Button, Checkbox } from '@/components/atoms';
import { Tag } from '@/components/elements';
import { applyChangeAction, discardChangeAction, undoChangeAction } from '@/actions/assistant';
import { RunProgress, underWay, useRun } from './RunProgress';

const RESULT = {
  done: { tone: 'success', label: 'Done' },
  skipped: { tone: 'warning', label: 'Skipped' },
  failed: { tone: 'danger', label: 'Failed' },
} as const;

/** A run: its steps as the server has them, then Undo while it is offered. */
export function ChangeRun({ draftId, run: saved, undoUntil }: { draftId: string; run: Run; undoUntil: string | null }) {
  const [live] = useRun(draftId, saved, false);
  const run = live ?? saved;
  const [undone, setUndone] = useState<ItemResult[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Checked once when shown; the server checks again when it is pressed.
  const [offered] = useState(() => undoUntil !== null && Date.now() < Date.parse(undoUntil));

  async function undo() {
    setBusy(true);
    const outcome = await undoChangeAction(draftId).catch(() => null);
    setBusy(false);
    if (outcome?.kind === 'applied') {
      setUndone(outcome.results);
    } else {
      setProblem(outcome && 'message' in outcome ? outcome.message : 'That did not go through.');
    }
  }

  return (
    <section
      className="assistant-card"
      aria-label="Changes applied"
      data-assistant-busy={busy || underWay(run) || undefined}
    >
      {undone ? (
        <>
          <p role="status">
            {undone.filter(r => r.state === 'done').length} of {undone.length} put back.
          </p>
          <ul className="assistant-changes">
            {undone.map(result => (
              <li key={result.key}>
                <span>
                  <Tag tone={RESULT[result.state].tone}>{RESULT[result.state].label}</Tag>{' '}
                  <strong>{result.label}</strong>
                </span>
                {result.message && <span className="muted">{result.message}</span>}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <RunProgress draftId={draftId} run={run} />
      )}
      {problem && <p role="alert">{problem}</p>}
      {offered && !undone && !underWay(run) && (
        <Button type="button" disabled={busy} onClick={() => void undo()}>
          Undo
        </Button>
      )}
    </section>
  );
}

/** Outlines, on the board behind the panel, the cards a proposal would change. */
function Highlight({ taskIds }: { taskIds: string[] }) {
  const ids = taskIds.filter(id => /^[0-9a-fA-F-]{36}$/.test(id));
  if (ids.length === 0) {
    return null;
  }
  const selector = ids.map(id => `[data-card-id="${id}"]`).join(',');

  return (
    <style>{`${selector} { outline: 2px solid var(--f-warn); box-shadow: 0 0 0 6px color-mix(in srgb, var(--f-warn) 25%, transparent); }`}</style>
  );
}

/** A proposal: each change, old to new, with a tick box. Nothing is saved until Apply is pressed. */
export function ChangeCard({
  change,
  replaced = false,
  paused = null,
}: {
  change: ChangeView;
  replaced?: boolean;
  /** A run that was waiting for an answer when the chat was reopened. */
  paused?: Run | null;
}) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState<{ run: Run; undoUntil: string | null } | null>(null);
  const [run, setRun] = useRun(change.draftId, paused, busy);
  const [closed, setClosed] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const chosen = change.items.filter(item => !skipped.includes(item.key)).map(item => item.key);

  if (applied) {
    return <ChangeRun draftId={change.draftId} {...applied} />;
  }
  if (closed || replaced) {
    return <p className="muted">{closed ?? 'Replaced by a later proposal.'}</p>;
  }

  async function apply(answer?: { key: string; choice: string }) {
    setBusy(true);
    setProblem(null);
    setRun(null);
    const outcome = await applyChangeAction(change.draftId, chosen, answer).catch(() => null);
    setBusy(false);
    if (outcome?.kind === 'applied') {
      setApplied(outcome);
    } else if (outcome?.kind === 'paused') {
      setRun(outcome.run);
    } else {
      setProblem(outcome?.message ?? 'That did not go through. Open the chat again to see what was saved.');
    }
  }

  const question = run?.state === 'needs_input' ? run.question : undefined;
  if (question && !busy) {
    return (
      <section className="assistant-card assistant-paused" aria-label={`Paused: ${change.title}`}>
        <Tag tone="warning">Paused: needs you</Tag>
        <h3 role="status">{question.text}</h3>
        <p className="muted">Nothing has been saved.</p>
        <div className="assistant-stack">
          {question.choices.map((option, i) => (
            <Button
              type="button"
              variant={i === 0 ? 'primary' : 'glass'}
              fullWidth
              key={option.id}
              onClick={() => void apply({ key: question.key, choice: option.id })}
            >
              {option.label}
            </Button>
          ))}
          <Button type="button" variant="ghost" fullWidth onClick={() => void discard()}>
            Cancel this
          </Button>
        </div>
      </section>
    );
  }
  if (busy && run) {
    return (
      <section className="assistant-card" aria-label={`Applying: ${change.title}`} data-assistant-busy>
        <RunProgress draftId={change.draftId} run={run} />
      </section>
    );
  }

  async function discard() {
    if (await discardChangeAction(change.draftId)) {
      setClosed('Discarded. Nothing changed.');
    } else {
      setProblem('This proposal has already been decided.');
    }
  }

  return (
    <section
      className="assistant-card"
      aria-label={`Proposal: ${change.title}`}
      data-assistant-busy={busy || undefined}
    >
      <div className="assistant-card-head">
        <h3>Proposed changes</h3>
        <Tag tone="warning">Not applied</Tag>
      </div>
      <p className="muted">{change.title}. Nothing has been saved.</p>
      <Highlight
        taskIds={change.items.flatMap(item => (item.taskId && chosen.includes(item.key) ? item.taskId : []))}
      />
      <ul className="assistant-changes">
        {change.items.map(item => (
          <li key={item.key}>
            <Checkbox
              isSelected={!skipped.includes(item.key)}
              isDisabled={busy}
              onChange={on => setSkipped(now => (on ? now.filter(k => k !== item.key) : [...now, item.key]))}
            >
              <strong>{item.label}</strong>
            </Checkbox>
            <span className="muted">{item.changes.map(c => `${c.field} ${c.from} → ${c.to}`).join(' · ')}</span>
            {item.note && <span className="assistant-caution">{item.note}</span>}
          </li>
        ))}
      </ul>
      {change.blocked.length > 0 && (
        <ul className="assistant-changes">
          {change.blocked.map((item, i) => (
            <li key={i}>
              <Tag tone="danger">Cannot</Tag> <strong>{item.label}</strong> <span className="muted">{item.reason}</span>
            </li>
          ))}
        </ul>
      )}
      {problem && <p role="alert">{problem}</p>}
      <div className="assistant-stack">
        <Button
          type="button"
          variant="primary"
          fullWidth
          disabled={busy || chosen.length === 0}
          onClick={() => void apply()}
        >
          {busy ? 'Applying…' : `Apply ${chosen.length} ${chosen.length === 1 ? 'change' : 'changes'}`}
        </Button>
        <Button type="button" variant="ghost" fullWidth disabled={busy} onClick={() => void discard()}>
          Discard
        </Button>
      </div>
    </section>
  );
}
