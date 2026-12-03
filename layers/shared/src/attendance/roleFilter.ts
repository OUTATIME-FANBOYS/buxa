import { personRoleLabel, type LogRoleFilter } from '@buxa/domain';

/**
 * The log's role filter: each choice is a person role from the domain, and it counts the visits of people who hold that role.
 * The label is the role's own label in the plural (Campers, Instructors, Organizers). The record is typed by LogRoleFilter, so a
 * role added to the domain's list must be given a choice here too.
 */
export const LOG_ROLE_FILTERS: Record<LogRoleFilter, { label: string; roles: readonly string[] }> = {
  camper: { label: `${personRoleLabel('camper')}s`, roles: ['camper'] },
  instructor: { label: `${personRoleLabel('instructor')}s`, roles: ['instructor'] },
  organizer: { label: `${personRoleLabel('organizer')}s`, roles: ['organizer'] },
  participant: { label: `${personRoleLabel('participant')}s`, roles: ['participant'] },
};
