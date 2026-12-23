import type { AssistantSettings } from '@buxa/server/assistant';
import type { ClockFormat } from '@buxa/domain';
import { formatCampTime } from '@buxa/shared';

/** The words for one audit entry. Written on the server, in camp time, so the browser shows exactly what was sent. */
export interface ActivityView {
  title: string;
  person: string;
  area: string;
  /** "Today 9:20 AM", in camp time. */
  when: string;
  /** The exact moment, for the CSV file. */
  at: string;
  status: { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' };
}

export type AssistantSettingsView = Omit<AssistantSettings, 'activity'> & { activity: ActivityView[] };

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
const VERB: Record<string, string> = {
  'assistant.propose': 'Proposed',
  'assistant.apply': 'Applied',
  'assistant.create_session': 'Created',
  'assistant.change': 'Edited and created',
  'assistant.confirm': 'Created',
  'assistant.discard': 'Discarded',
  'assistant.undo': 'Undid',
  'assistant.refuse': 'Refused',
};
/** What a tool works on, in words. */
const THING: Record<string, string> = {
  'session.propose': 'a new session',
  'tasks.create': 'new tasks',
  'tasks.change': 'task changes',
  'classes.edit': 'class changes',
  'sessions.edit': 'session changes',
  'groups.save': 'group changes',
  'rooms.save': 'room changes',
  'placement.auto': 'a placement',
  'placement.enrol': 'enrolments',
};
const STATUS: Record<string, ActivityView['status']> = {
  proposed: { label: 'Waiting', tone: 'warning' },
  reviewed: { label: 'Reviewed', tone: 'neutral' },
  expired: { label: 'Expired', tone: 'neutral' },
  created: { label: 'Created', tone: 'success' },
  discarded: { label: 'Discarded', tone: 'neutral' },
  undone: { label: 'Undone', tone: 'neutral' },
  refused: { label: 'Refused', tone: 'danger' },
  superseded: { label: 'Replaced', tone: 'neutral' },
};

export interface ActivityClock {
  timeZone: string;
  clockFormat: ClockFormat;
}

function when(at: Date, clock: ActivityClock, now: Date): string {
  const day = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: clock.timeZone }).format(date);
  const daysAgo = Math.round((Date.parse(day(now)) - Date.parse(day(at))) / 86_400_000);
  const words = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-GB', { timeZone: clock.timeZone, ...options }).format(at);
  const date =
    daysAgo === 0
      ? 'Today'
      : daysAgo === 1
        ? 'Yesterday'
        : daysAgo < 7
          ? words({ weekday: 'short' })
          : words({
              day: 'numeric',
              month: 'short',
              ...(day(at).slice(0, 4) === day(now).slice(0, 4) ? {} : { year: 'numeric' }),
            });

  return `${date} ${formatCampTime(at.toISOString(), clock.timeZone, clock.clockFormat)}`;
}

function title({ action, tool, subject }: AssistantSettings['activity'][number]): string {
  if (action === 'assistant.settings' || action === 'assistant.kill_switch') {
    return action === 'assistant.settings' ? 'Changed settings' : 'Switched the assistant on or off';
  }
  const words = `${VERB[action] ?? action} ${THING[tool ?? ''] ?? 'a change'}`;

  return subject ? `${words}: ${subject}` : words;
}

export function activityView(
  rows: AssistantSettings['activity'],
  clock: ActivityClock,
  now = new Date(),
): ActivityView[] {
  return rows.map(row => ({
    title: title(row),
    person: row.person,
    area: AREA[row.tool?.split(/[._]/)[0] ?? ''] ?? 'Settings',
    when: when(new Date(row.at), clock, now),
    at: row.at,
    status: STATUS[row.result] ?? { label: row.result || 'Saved', tone: 'neutral' },
  }));
}
