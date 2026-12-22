'use client';

import { useEffect, useState } from 'react';
import type { Run, RunState, RunStep } from '@buxa/server/assistant';
import { Button, Icon } from '@/components/atoms';

const FAN_OUT_ABOVE = 5;
const POLL_MS = 1000;

const RUN: Record<RunState, string> = {
  checking: 'Checking',
  needs_input: 'Paused: needs you',
  ready: 'Ready',
  applying: 'Saving',
  done: 'Done',
  partial: 'Partly done',
  failed: 'Nothing saved',
  stopped: 'Stopped',
};

/** The step's state as a mark, with its name for a screen reader. */
function StepMark({ step }: { step: RunStep }) {
  const [tone, label, icon] = step.skipped
    ? (['warn', 'Skipped', 'ban'] as const)
    : (
        {
          done: ['ok', 'Done', 'check'],
          failed: ['crit', 'Failed', 'x'],
          needs_you: ['warn', 'Needs you', 'alert'],
          running: ['info', 'Saving', null],
          waiting: ['neutral', 'Waiting', null],
        } as const
      )[step.state];

  return (
    <span className={`assistant-mark assistant-mark--${tone}`}>
      {icon && <Icon name={icon} size={16} />}
      <span className="sr-only">{label}</span>
    </span>
  );
}

export const underWay = (run: Run): boolean => run.state === 'checking' || run.state === 'applying';

const runUrl = (draftId: string) => `/api/assistant/runs/${draftId}`;

async function readRun(draftId: string): Promise<Run | null> {
  const response = await fetch(runUrl(draftId), { cache: 'no-store' });

  return response.ok ? ((await response.json()) as { run: Run }).run : null;
}

/** The server's run, read again every second while `active`. It is the only source of the list. */
export function useRun(draftId: string, initial: Run | null, active: boolean) {
  const [run, setRun] = useState<Run | null>(initial);
  const polling = active || (run !== null && underWay(run));

  useEffect(() => {
    if (!polling) {
      return;
    }
    const timer = setInterval(() => {
      void readRun(draftId).then(
        next => next && setRun(next),
        () => {},
      );
    }, POLL_MS);

    return () => clearInterval(timer);
  }, [draftId, polling]);

  return [run, setRun] as const;
}

/** The steps of an apply: the count, then each one. A long run is folded to its count, with what did not save kept in view. */
export function RunProgress({ draftId, run }: { draftId: string; run: Run }) {
  const [stopping, setStopping] = useState(false);
  const done = run.steps.filter(step => step.state === 'done').length;
  const skipped = run.steps.filter(step => step.skipped).length;
  const failed = run.steps.filter(step => step.state === 'failed' && !step.skipped).length;
  const running = underWay(run);
  const long = run.steps.length > FAN_OUT_ABOVE;
  const list = (steps: RunStep[]) => (
    <ul className="assistant-steps">
      {steps.map(step => (
        <li key={step.key}>
          <StepMark step={step} />
          <span>
            <strong>{step.label}</strong>
            {step.message && <span className="muted">{step.message}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
  const count = (state: RunStep['state']) => run.steps.filter(step => step.state === state).length;
  const summary = [
    `${done} of ${run.steps.length} saved`,
    ...(count('running') ? [`${count('running')} saving`] : []),
    ...(running && count('waiting') ? [`${count('waiting')} waiting`] : []),
    ...(count('needs_you') ? [`${count('needs_you')} needs you`] : []),
    ...(skipped ? [`${skipped} skipped`] : []),
    ...(failed ? [`${failed} failed`] : []),
  ].join(' · ');
  const groups = [...new Set(run.steps.map(step => step.group))];

  return (
    <>
      <p className="assistant-summary" role="status">
        <strong>{RUN[run.state]}</strong>
        <span className="muted">
          {summary}
          {run.state === 'stopped' && '. The rest were not saved.'}
        </span>
      </p>
      {long ? (
        <div className="assistant-fan">
          {groups.map(group => (
            <section key={group ?? ''}>
              {group && <h4>{group}</h4>}
              {list(run.steps.filter(step => step.group === group))}
            </section>
          ))}
        </div>
      ) : (
        list(run.steps)
      )}
      {running && (
        <>
          <p className="muted">You can close this. The progress stays in the chat.</p>
          <Button
            type="button"
            variant="glass"
            disabled={stopping}
            onClick={() => {
              setStopping(true);
              void fetch(runUrl(draftId), { method: 'POST' }).catch(() => setStopping(false));
            }}
          >
            {stopping ? 'Stopping…' : 'Stop'}
          </Button>
        </>
      )}
    </>
  );
}
