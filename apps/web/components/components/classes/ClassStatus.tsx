import type { Class } from '@buxa/contracts';
import { Pill } from '@/components/elements';
import { classState } from '@buxa/shared';

/** Whether a class has places, is full, or is full with a waitlist. The words and tone come from classState in @buxa/shared. */
export function ClassStatus({ cls }: { cls: Pick<Class, 'capacity' | 'seatsTaken' | 'waitlisted'> }) {
  const state = classState(cls);

  return <Pill tone={state.tone}>{state.label}</Pill>;
}
