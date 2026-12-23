import { z } from 'zod';
import { SeriesWeekdaysSchema } from './classes';

/**
 * The assistant's plan for one new session and its classes (docs/specs/agents.md). Every field is optional so that a half-made plan can
 * be shown and completed; the checks say what is missing. The strict New session and New class schemas are applied before anything is
 * saved.
 */
const text = z.string().trim().max(200).optional();

export const PlanClassSchema = z.object({
  name: text,
  days: SeriesWeekdaysSchema.optional(),
  startTime: text,
  endTime: text,
  room: text,
  places: z.number().int().optional(),
  ageMin: z.number().int().optional(),
  ageMax: z.number().int().optional(),
  instructorId: z.string().uuid().optional(),
  /** A name as the model or the person wrote it. Resolved to instructorId when the plan is checked. */
  instructor: text,
});
export type PlanClass = z.infer<typeof PlanClassSchema>;

export const PlanInputSchema = z.object({
  name: text,
  startDate: text,
  endDate: text,
  ageMin: z.number().int().optional(),
  ageMax: z.number().int().optional(),
  // A session can be set up first and given its classes later.
  classes: z.array(PlanClassSchema).max(12, 'A plan holds up to 12 classes.').default([]),
});
export type PlanInput = z.infer<typeof PlanInputSchema>;

export type CheckStatus = 'ok' | 'warning' | 'blocker';

export interface PlanCheck {
  kind: 'session' | 'required' | 'room' | 'instructor' | 'ages' | 'capacity';
  status: CheckStatus;
  message: string;
  /** Which class the check is about; absent for the session. */
  classIndex?: number;
}

export interface PlanMissing {
  field: string;
  label: string;
  classIndex?: number;
}
