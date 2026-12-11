import { can, type Actor } from './permissions';

/**
 * The one rule for task text that names a child. Every surface that shows task text (the board, the task dialog, the assistant's
 * task reads) asks this module, so no surface decides for itself.
 *
 * A task "has child references" when it @-mentions a person as a camper, or when it is flagged as containing child information
 * (the flag-on-save check, step 4B). A viewer without `people:read_child_details` sees such a task's text replaced; the task itself
 * (status, assignee, dates) stays visible and editable. See docs/assistant-privacy.md.
 */
export interface ChildReferences {
  /** People the task @-mentions as campers. */
  readonly mentionedPersonIds: readonly string[];
  /** Set by the flag-on-save check (step 4B). Absent or false until that check ships. */
  readonly containsChildInfo?: boolean;
}

export function hasChildReferences(refs: ChildReferences): boolean {
  return refs.mentionedPersonIds.length > 0 || refs.containsChildInfo === true;
}

export function canSeeChildDetails(actor: Actor): boolean {
  return can(actor, 'people:read_child_details');
}

/** True when this actor must not see the task's text. Hides the text only, never the task. */
export function hidesChildText(actor: Actor, refs: ChildReferences): boolean {
  return hasChildReferences(refs) && !canSeeChildDetails(actor);
}
