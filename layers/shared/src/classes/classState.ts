import type { Class } from '@buxa/contracts';
import { seatFor, seatsLeft } from '@buxa/domain';
import type { Tone } from '../tones';

/** Whether a class has places, is full, or is full with a waitlist. Always a word, never colour alone. The seat rule is the domain's. */
export function classState(cls: Pick<Class, 'capacity' | 'seatsTaken' | 'waitlisted'>): {
  label: string;
  tone: Tone;
  full: boolean;
} {
  if (seatFor(cls.capacity, cls.seatsTaken).kind === 'full') {
    return { label: cls.waitlisted > 0 ? 'Full, with a waitlist' : 'Full', tone: 'warn', full: true };
  }

  return { label: `${seatsLeft(cls.capacity, cls.seatsTaken)} left`, tone: 'ok', full: false };
}
