import { CAMP } from './roster';
import type { ResetPlan } from './reset';

/** The confirmation the operator reads before a reset: what goes, what stays, and what happens next. Pure, so it can be tested. */
export function describeReset(plan: ResetPlan, target: string): string {
  return [
    `This will DELETE these rows of ${CAMP.name} from ${target}:`,
    `  ${plan.people} people (mock campers, guardians and staff; people linked to a login are kept)`,
    `  ${plan.households} households`,
    `  ${plan.memberships} memberships`,
    `  ${plan.badges} badges`,
    `  ${plan.checkIns} check-ins`,
    'Kept: the camp itself, its members, the audit log, and every person linked to a login (such as a teacher who signed up). The camp is then seeded again from the roster.',
  ].join('\n');
}
