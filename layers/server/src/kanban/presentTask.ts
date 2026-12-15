import { hasChildReferences, hidesChildText, type Actor } from '@buxa/domain';
import type { ActivityItem, Task } from '@buxa/contracts';

/** What the staff board shows in place of text a viewer may not see. The task itself is never hidden. */
export const HIDDEN_TITLE = 'Task that mentions a camper';
export const HIDDEN_DESCRIPTION = 'This task mentions a camper.';
export const HIDDEN_SUBTASK = 'Hidden item';

export interface TaskChildMentionRow {
  taskId: string;
  personId: string;
  name: string;
}

/**
 * One task as this actor may see it. Every path that returns a task (the board, create, update, conflict, restore) goes through here,
 * so the rule is applied once. When the task names a child and the actor lacks people:read_child_details, the text (title, description,
 * subtask titles and comments) is replaced and the names are withheld. Status, assignee, dates and priority are left as stored.
 */
export function presentTask(actor: Actor, task: Task, mentions: readonly TaskChildMentionRow[]): Task {
  const mine = mentions.filter(m => m.taskId === task.id);
  const refs = { mentionedPersonIds: mine.map(m => m.personId) };
  if (!hasChildReferences(refs)) {
    return { ...task, mentionsCamper: false, childTextHidden: false, childMentions: [] };
  }
  if (!hidesChildText(actor, refs)) {
    return {
      ...task,
      mentionsCamper: true,
      childTextHidden: false,
      childMentions: mine.map(m => ({ personId: m.personId, name: m.name })),
    };
  }

  return {
    ...task,
    title: HIDDEN_TITLE,
    description: HIDDEN_DESCRIPTION,
    subtasks: task.subtasks.map(s => ({ ...s, title: HIDDEN_SUBTASK })),
    comments: [],
    mentionsCamper: true,
    childTextHidden: true,
    childMentions: [],
  };
}

/**
 * One activity line as this actor may see it. A line about a task that names a camper, for a viewer who may not see child details, has
 * its task title and any subtask text replaced, as the task itself is. Lines about boards, columns and members carry no task text.
 */
export function presentActivity(
  actor: Actor,
  line: ActivityItem,
  mentions: readonly TaskChildMentionRow[],
): ActivityItem {
  if (line.taskId === null) {
    return line;
  }
  const mine = mentions.filter(m => m.taskId === line.taskId);
  if (!hidesChildText(actor, { mentionedPersonIds: mine.map(m => m.personId) })) {
    return line;
  }

  return {
    ...line,
    taskTitle: line.taskTitle === null ? null : HIDDEN_TITLE,
    detail: /subtask/.test(line.verb) ? HIDDEN_SUBTASK : line.detail,
  };
}
