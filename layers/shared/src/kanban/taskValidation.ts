const MAX_TITLE = 140;
export const TITLE_REQUIRED = 'A task needs a title.';
export const TITLE_TOO_LONG = 'Keep titles under 140 characters.';
export const DUE_BEFORE_START = 'Due date can’t be before the start date.';
export const PROJECT_REQUIRED = 'Choose a project for this task.';

/** The messages for a task form, by field. A field is absent when it is fine. */
export interface TaskFormErrors {
  title?: string;
  due?: string;
  project?: string;
}

/** Every message a new task needs fixed before it can be created. The form shows them all at once. */
export function newTaskErrors(input: {
  title: string;
  start: string;
  due: string;
  hasProject: boolean;
}): TaskFormErrors {
  return {
    title: titleError(input.title),
    due: datesError(input.start, input.due),
    project: input.hasProject ? undefined : PROJECT_REQUIRED,
  };
}

/** The message for a bad task title, or undefined when it is fine. */
export function titleError(raw: string): string | undefined {
  const t = raw.trim();
  if (!t) {
    return TITLE_REQUIRED;
  }
  if (t.length > MAX_TITLE) {
    return TITLE_TOO_LONG;
  }

  return undefined;
}

/** The message when the due date is before the start date, or undefined. ISO dates compare as strings. */
export function datesError(start: string, due: string): string | undefined {
  return start && due && due < start ? DUE_BEFORE_START : undefined;
}
