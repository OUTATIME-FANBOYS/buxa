import type { PlanClass, PlanInput } from '@buxa/contracts';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const daysLabel = (days: PlanClass['days']): string =>
  days && days.length > 0
    ? [...days]
        .sort((a, b) => a - b)
        .map(d => DAYS[d - 1])
        .join(', ')
    : 'Days not set';

export const scheduleLabel = (c: PlanClass): string =>
  `${daysLabel(c.days)} · ${c.startTime ?? '?'}–${c.endTime ?? '?'}`;

export const agesLabel = (plan: Pick<PlanInput, 'ageMin' | 'ageMax'>): string =>
  plan.ageMin === undefined || plan.ageMax === undefined ? 'Ages not set' : `Ages ${plan.ageMin}–${plan.ageMax}`;
