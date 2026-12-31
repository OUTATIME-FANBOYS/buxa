import type { ActionState } from '@buxa/shared';

/** What the action answered: a refusal is announced at once, a success politely. */
export function FormMessage({ state }: { state: ActionState }) {
  if (state.status === 'idle' || !state.message) {
    return null;
  }

  return state.status === 'error' ? (
    <p className="field-error" role="alert">
      {state.message}
    </p>
  ) : (
    <p className="muted" role="status">
      {state.message}
    </p>
  );
}
