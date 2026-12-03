import type { AssignRole } from '@buxa/domain';

/** The label for a role on the roster and in its CSV: "Camper" or "Staff". */
export const ROSTER_ROLE_LABEL: Record<AssignRole, string> = { camper: 'Camper', staff: 'Staff' };
