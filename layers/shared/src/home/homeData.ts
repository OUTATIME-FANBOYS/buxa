/**
 * The data each home screen renders. One discriminated union keyed by `kind`. The server (getHomeData) builds the variant for the
 * person's landing; the client does no filtering.
 *
 * A field is null when the viewer may not see it. A list is an empty array when the viewer may see it and there is nothing to show.
 * The UI removes a card whose data is null or empty; it never shows a card with nothing in it. Each field comes from the same
 * permission layer as the page it links to, so a number here always matches the list behind it.
 *
 * Times and days are camp-local: the server converts once (see layers/server/src/shared/campDay.ts). Dates are `YYYY-MM-DD`.
 */

import type { CheckInsByDay } from '../camp/campHomeTypes';
import type { HomeKind } from '@buxa/domain';

export type { HomeKind };

/** The camp a home is for, and the day it is for. */
export interface HomeCamp {
  campId: string;
  name: string;
  /** The camp's own IANA zone. Every time on the screen is shown in it. */
  timeZone: string;
  /** Today's camp-local day, `YYYY-MM-DD`. */
  today: string;
}

/** One class as a home screen lists it. `startsAt` is an instant (ISO); show it in `HomeCamp.timeZone`. */
export interface HomeClass {
  id: string;
  className: string;
  startsAt: string;
  location: string;
}

/** People on site and checked in today. Each is null when the viewer may not read attendance. */
export interface TodayAtCamp {
  onSite: number | null;
  checkedInToday: number | null;
}

/**
 * One task as a home screen shows it. A restricted task (it names a child and the viewer may not see child details) has `title`
 * null and `restricted` true. Status, due date and assignee are kept. The title never reaches the client for a restricted task.
 */
export interface HomeTask {
  id: string;
  boardId: string;
  boardName: string;
  title: string | null;
  restricted: boolean;
  /** `YYYY-MM-DD`, or null. */
  due: string | null;
  assigneeId: string | null;
  overdue: boolean;
  dueSoon: boolean;
}

/**
 * The tasks card. Built from the same visible set as the rows, so a count always equals the list its link opens.
 * `open` counts open tasks; `overdue` and `dueSoon` are subsets of it. `rows` is capped by the builder (overdue first).
 */
export interface TaskSummary {
  open: number;
  overdue: number;
  dueSoon: number;
  rows: HomeTask[];
}

/** One row of the admin Needs attention card. `action` is the button's words; `href` is the page that fixes the item. */
export interface AttentionItem {
  id: string;
  kind: 'staffing' | 'placement' | 'waitlist' | 'task';
  title: string;
  subtitle: string;
  action: string;
  href: string;
}

/** Needs attention: `total` is every item, `items` the first few in card order. The card is removed when `total` is 0. */
export interface NeedsAttention {
  total: number;
  items: AttentionItem[];
}

/** The health of one live session that has not ended. The admin home lists one per live session. */
export interface SessionHealth {
  sessionId: string;
  name: string;
  href: string;
  /** Places over the session's series (each series counted once). */
  places: number;
  /** Places taken by enrolled campers over the same series. */
  filled: number;
  waitlisted: number;
  /** Campers not placed in a group. Null when the viewer may not place campers. */
  unplaced: number | null;
}

/** An upcoming class as the admin home lists it. `day` and `time` are already in camp time (for example "Tue 5 Jan", "10:25–16:25"). */
export interface AdminClass {
  id: string;
  className: string;
  day: string;
  time: string;
  location: string;
}

/** Staff on site, and how many staff the camp has. Null when the viewer may not read attendance or people. */
export interface StaffOnSite {
  onSite: number;
  total: number;
}

/** The admin tasks card: the open tasks the viewer may see, by status, and the same summary the card's rows come from. */
export interface AdminTasks extends TaskSummary {
  /** Visible open tasks whose column is "open" (To do) and "active" (In progress). */
  toDo: number;
  inProgress: number;
}

/** The admin home: the camp at a glance, with the same permission layer as the camp pages. */
export interface AdminHome {
  kind: 'admin';
  firstName: string;
  camp: HomeCamp;
  /** Null when the viewer may not read the items behind any row. Removed when `total` is 0. */
  attention: NeedsAttention | null;
  /** Null when the viewer may read neither attendance nor people. */
  today: TodayAtCamp | null;
  /** Classes whose time covers now, across live sessions. Null when the viewer may not read classes. */
  classesRunning: number | null;
  /** Null when the viewer may not read attendance or people. */
  staffOnSite: StaffOnSite | null;
  /** One entry per live session that has not ended, in start order. Empty when there is none. */
  sessionHealth: SessionHealth[];
  /** Null when the viewer may not read classes. Empty when there are none. */
  upcomingClasses: AdminClass[] | null;
  /** Null when the viewer may not read attendance. */
  checkInsByDay: CheckInsByDay | null;
  /** Null when the viewer may not read tasks (tasks:read). */
  tasks: AdminTasks | null;
}

/** The roster numbers for one class: how many campers, and their youngest and oldest ages. Names are not in this shape. */
export interface ClassRoster {
  classId: string;
  campers: number;
  /** Youngest and oldest camper age, or null when no camper has a date of birth. */
  ageMin: number | null;
  ageMax: number | null;
}

/** A camper on a class with a health alert (an allergy or a medical need). Only with people:read_child_details. */
export interface CamperAlert {
  camperId: string;
  name: string;
  /** The alert as the record states it, for example "Peanut allergy". */
  label: string;
}

/** The teacher home. No camp-wide numbers: only the teacher's own classes and, when granted, their tasks and check-in. */
export interface TeacherHome {
  kind: 'teacher';
  firstName: string;
  camp: HomeCamp;
  /** The assigned classes meeting today, earliest first. Null when the viewer may not read classes. */
  todayClasses: HomeClass[] | null;
  /** The next assigned class after today, when there is one. Used for "No class today. Next: ...". */
  nextClass: HomeClass | null;
  /** Assigned classes over the next seven camp-local days, today included. Null when the viewer may not read classes. */
  thisWeek: HomeClass[] | null;
  /** The roster numbers for the first class today. Null when there is no class today or the viewer may not read the roster. */
  todayRoster: ClassRoster | null;
  /**
   * Campers on the first class today with an alert. Null without people:read_child_details (the card is removed); empty when none.
   * Nothing in this list is shown to a viewer who may not see child details.
   */
  alerts: CamperAlert[] | null;
  /** True when the viewer may record attendance (instructor.check_in_out or a higher role). The Take attendance button shows only then. */
  canCheckIn: boolean;
  /** Null when the viewer has no board access (tasks:read). The tasks card and the "My tasks" link are removed then. */
  tasks: TaskSummary | null;
}

/** One class a child is enrolled in, in the camp's own zone (the server converts once; the client never shifts a time). */
export interface ParentClass {
  id: string;
  childId: string;
  childName: string;
  className: string;
  /** The session the class belongs to, or null. */
  sessionName: string | null;
  startsAt: string;
  endsAt: string;
  location: string;
  /** The camp's IANA zone. Times and days for this class are shown in it. */
  timeZone: string;
}

/** One child in a family's area. The status and the next class come from the same permission layer as the child's page. */
export interface ParentChild {
  id: string;
  givenName: string;
  familyName: string;
  /** Whole years on the camp's today. */
  age: number;
  campId: string;
  campName: string;
  timeZone: string;
  /** The latest check-in today (camp day), or null when the child has not arrived. */
  checkedInAt: string | null;
  /** The child's first class that has not started yet, or null when nothing is left. */
  nextClass: ParentClass | null;
}

/** The classes on one camp-local day, across the viewer's children. `day` is `YYYY-MM-DD` in the zone of each class's camp. */
export interface ParentWeekDay {
  day: string;
  classes: ParentClass[];
}

/** The family home. It shows only the viewer's own children; it has no task data. */
export interface ParentHome {
  kind: 'parent';
  firstName: string;
  children: ParentChild[];
  /** The next seven camp-local days (today included), with only days that have a class. Earliest first. */
  week: ParentWeekDay[];
}

/** The plain camp home: a viewer who is not staff and not an instructor. It shows today at camp and the upcoming classes. */
export interface CampHomeData {
  kind: 'camp';
  firstName: string;
  camp: HomeCamp;
  /** Null when the viewer may read neither attendance nor people. */
  today: TodayAtCamp | null;
  /** Null when the viewer may not read classes. */
  upcomingClasses: HomeClass[] | null;
}

export type HomeData = AdminHome | TeacherHome | ParentHome | CampHomeData;
