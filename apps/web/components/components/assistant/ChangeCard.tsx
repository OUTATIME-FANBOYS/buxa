'use client';

import { useState } from 'react';
import type { ChangeView, ItemResult } from '@buxa/server/assistant';
import { Button, Checkbox } from '@/components/atoms';
import { Tag } from '@/components/elements';
import { applyChangeAction, discardChangeAction, undoChangeAction } from '@/actions/assistant';

const RESULT = {
  done: { tone: 'success', label: 'Done' },
  skipped: { tone: 'warning', label: 'Skipped' },
  failed: { tone: 'danger', label: 'Failed' },
} as const;

/** What happened to each item that was applied, with Undo while it is offered. */
export function ChangeResults({
  draftId,
  results: applied,
  undoUntil,
}: {
  draftId: string;
  results: ItemResult[];
  undoUntil: string | null;
}) {
  const [undone, setUndone] = useState<ItemResult[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Checked once when shown; the server checks again when it is pressed.
  const [offered] = useState(() => undoUntil !== null && Date.now() < Date.parse(undoUntil));
  const results = undone ?? applied;
  const done = results.filter(result => result.state === 'done').length;

  async function undo() {
    setBusy(true);
    const outcome = await undoChangeAction(draftId).catch(() => null);
    setBusy(false);
    if (outcome?.kind === 'applied') {
      setUndone(outcome.results);
    } else {
      setProblem(outcome?.message ?? 'That did not go through.');
    }
  }

  return (
    <section className="assistant-card" aria-label="Changes applied">
      <p role="status">
        {done} of {results.length} {results.length === 1 ? 'change' : 'changes'} {undone ? 'put back' : 'saved'}.
      </p>
      <ul className="assistant-changes">
        {results.map(result => (
          <li key={result.key}>
            <Tag tone={RESULT[result.state].tone}>{RESULT[result.state].label}</Tag> <strong>{result.label}</strong>
            {result.message && <span className="muted"> {result.message}</span>}
          </li>
        ))}
      </ul>
      {problem && <p role="alert">{problem}</p>}
      {offered && !undone && (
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

  return <style>{`${selector} { outline: 2px dashed var(--accent); outline-offset: 2px; }`}</style>;
}

/** A proposal: each change, old to new, with a tick box. Nothing is saved until Apply is pressed. */
export function ChangeCard({ change, replaced = false }: { change: ChangeView; replaced?: boolean }) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState<{ results: ItemResult[]; undoUntil: string | null } | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const chosen = change.items.filter(item => !skipped.includes(item.key)).map(item => item.key);

  if (applied) {
    return <ChangeResults draftId={change.draftId} {...applied} />;
  }
  if (closed || replaced) {
    return <p className="muted">{closed ?? 'Replaced by a later proposal.'}</p>;
  }

  async function apply() {
    setBusy(true);
    setProblem(null);
    const outcome = await applyChangeAction(change.draftId, chosen).catch(() => null);
    setBusy(false);
    if (outcome?.kind === 'applied') {
      setApplied(outcome);
    } else {
      setProblem(outcome?.message ?? 'That did not go through. Open the chat again to see what was saved.');
    }
  }

  async function discard() {
    if (await discardChangeAction(change.draftId)) {
      setClosed('Discarded. Nothing changed.');
    } else {
      setProblem('This proposal has already been decided.');
    }
  }

  return (
    <section className="assistant-card" aria-label={`Proposal: ${change.title}`}>
      <div className="row">
        <Tag tone="accent">Proposal</Tag>
        <Tag tone="warning">Nothing saved yet</Tag>
      </div>
      <h3>{change.title}</h3>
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
            {item.changes.map(c => (
              <span className="muted" key={c.field}>
                {c.field}: {c.from} → {c.to}
              </span>
            ))}
            {item.note && <Tag tone="warning">{item.note}</Tag>}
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
      <div className="row">
        <Button type="button" variant="primary" disabled={busy || chosen.length === 0} onClick={() => void apply()}>
          {busy ? 'Applying…' : `Apply ${chosen.length} ${chosen.length === 1 ? 'change' : 'changes'}`}
        </Button>
        <Button type="button" disabled={busy} onClick={() => void discard()}>
          Discard
        </Button>
      </div>
    </section>
  );
}
