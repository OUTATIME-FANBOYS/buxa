/**
 * A run is what happened when a proposal was applied: one step per item, saved as each one happens. The screen draws its list from
 * these and nothing else.
 */

export type RunState = 'checking' | 'needs_input' | 'ready' | 'applying' | 'done' | 'partial' | 'failed' | 'stopped';
export type StepState = 'waiting' | 'running' | 'done' | 'needs_you' | 'failed';

export interface RunStep {
  key: string;
  label: string;
  /** The group it goes to, when the item places someone: a long run is laid out by it. */
  group?: string;
  state: StepState;
  /** Set on a failed step that was left alone on purpose: changed since, or left out. */
  skipped?: boolean;
  message?: string;
}

export interface Run {
  state: RunState;
  steps: RunStep[];
  /** While paused: what is wrong and what the person may choose. */
  question?: { key: string; text: string; choices: Array<{ id: string; label: string }> };
  /** The answers given so far, by item key. */
  answers: Record<string, string>;
  /** The items that were ticked. */
  keys: string[];
  updatedAt: string;
}

export const LEAVE_OUT = 'leave-out';
export const PAUSE_TTL_MS = 30 * 60 * 1000;
/** A run with no progress for this long was cut off: the server stopped before it finished. */
export const STALLED_MS = 2 * 60 * 1000;

export const isUnderWay = (run: Pick<Run, 'state'>): boolean => run.state === 'checking' || run.state === 'applying';

export function finalState(steps: readonly RunStep[], stopped: boolean): RunState {
  if (stopped) {
    return 'stopped';
  }
  const done = steps.filter(step => step.state === 'done').length;

  return done === steps.length ? 'done' : done > 0 ? 'partial' : 'failed';
}

/** A run that was cut off, shown as it truly stands. */
export function asSeen(run: Run, now: Date): Run {
  if (!isUnderWay(run) || now.getTime() - Date.parse(run.updatedAt) < STALLED_MS) {
    return run;
  }

  return {
    ...run,
    state: 'partial',
    steps: run.steps.map(step =>
      step.state === 'running'
        ? { ...step, state: 'failed', message: 'The run was cut off here. Check whether this one saved.' }
        : step,
    ),
  };
}
