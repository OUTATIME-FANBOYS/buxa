/*
 * The household half of the family portal's rule (buxa_guardian_camps_v2), as SQL for staff screens: which of one person's
 * conditions hold. The caller's row-level security limits the rows to the current camp. `person` is a column or parameter name
 * written in code, never a value from a request.
 */

/** True when the person carries the guardian mark in some household. */
export const guardianMarkSql = (person: string): string =>
  `EXISTS (SELECT 1 FROM household_members g WHERE g.person_id = ${person} AND g.is_guardian)`;

/** True when a household where the person is a guardian holds a child: a member without the mark, not archived. */
export const guardedChildSql = (person: string): string =>
  `EXISTS (SELECT 1 FROM household_members g
             JOIN household_members c ON c.org_id = g.org_id AND c.household_id = g.household_id AND NOT c.is_guardian
             JOIN people child ON child.org_id = c.org_id AND child.id = c.person_id AND child.archived_at IS NULL AND buxa_is_minor(child.date_of_birth)
            WHERE g.person_id = ${person} AND g.is_guardian)`;
