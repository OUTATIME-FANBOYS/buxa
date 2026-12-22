import type { AssistantSettings } from '@buxa/server/assistant';

const ACTION: Record<string, string> = {
  'assistant.propose': 'Proposed',
  'assistant.apply': 'Applied',
  'assistant.create_session': 'Created a session',
  'assistant.change': 'Edited and created',
  'assistant.confirm': 'Confirmed',
  'assistant.discard': 'Discarded',
  'assistant.undo': 'Undid',
  'assistant.refuse': 'Refused',
  'assistant.settings': 'Changed settings',
  'assistant.kill_switch': 'Switched on or off',
};
const RESULT: Record<string, string> = {
  created: 'Created',
  discarded: 'Discarded',
  undone: 'Undone',
  refused: 'Refused',
  superseded: 'Replaced',
  proposed: 'Waiting for the person',
};
/** A tool name starts with its subject, which names the area. */
const AREA: Record<string, string> = {
  session: 'Sessions',
  sessions: 'Sessions',
  class: 'Sessions',
  classes: 'Sessions',
  staffing: 'Sessions',
  instructors: 'Sessions',
  teacher: 'Sessions',
  placement: 'Placement',
  groups: 'Groups and rooms',
  rooms: 'Groups and rooms',
  attendance: 'Attendance',
  task: 'Projects',
  tasks: 'Projects',
  project: 'Projects',
  people: 'People',
  reports: 'Reports',
};

export function activityRow(row: AssistantSettings['activity'][number]) {
  return {
    // The server and the browser must write the same words, so the time zone is fixed here and named.
    time: `${new Date(row.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`,
    person: row.person,
    area: AREA[row.tool?.split(/[._]/)[0] ?? ''] ?? '—',
    action: ACTION[row.action] ?? row.action,
    result: RESULT[row.result] ?? (row.result || '—'),
  };
}
