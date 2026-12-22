'use client';

import { useEffect, useState } from 'react';
import type { Run, RunState, RunStep } from '@buxa/server/assistant';
import { Button } from '@/components/atoms';
import { Tag } from '@/components/elements';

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

function StepTag({ step }: { step: RunStep }) {
  if (step.skipped) {
    return <Tag tone="warning">Skipped</Tag>;
  }
  switch (step.state) {
    case 'done':
      return <Tag tone="success">Done</Tag>;
    case 'failed':
      return <Tag tone="danger">Failed</Tag>;
    case 'needs_you':
      return <Tag tone="warning">Needs you</Tag>;
    case 'running':
      return <Tag tone="accent">Saving</Tag>;
    default:
      return <Tag>Waiting</Tag>;
  }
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
    <ul className="assistant-changes">
      {steps.map(step => (
        <li key={step.key}>
          <span>
            <StepTag step={step} /> <strong>{step.label}</strong>
          </span>
          {step.message && <span className="muted">{step.message}</span>}
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <p role="status">
        {RUN[run.state]}. {done} of {run.steps.length} saved
        {skipped > 0 && `, ${skipped} skipped`}
        {failed > 0 && `, ${failed} failed`}.{run.state === 'stopped' && ' The rest were not saved.'}
      </p>
      {long ? (
        <>
          <progress max={run.steps.length} value={done + skipped + failed} aria-label="Progress" />
          {list(run.steps.filter(step => step.state !== 'done' && step.state !== 'waiting'))}
          <details>
            <summary>All {run.steps.length}</summary>
            {list(run.steps)}
          </details>
        </>
      ) : (
        list(run.steps)
      )}
      {running && (
        <Button
          type="button"
          disabled={stopping}
          onClick={() => {
            setStopping(true);
            void fetch(runUrl(draftId), { method: 'POST' }).catch(() => setStopping(false));
          }}
        >
          {stopping ? 'Stopping…' : 'Stop'}
        </Button>
      )}
    </>
  );
}
