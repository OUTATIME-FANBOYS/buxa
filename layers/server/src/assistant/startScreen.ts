import { isInstructorView } from '@buxa/domain';
import type { Class } from '@buxa/contracts';
import { formatCampTime } from '@buxa/shared';
import { classesWithoutInstructor, dueTasks, unplacedBySession } from './areaTools';
import { toolAllowed, type Wired } from './catalogue';
import type { Switches } from './switches';
import { unwrap } from './toolKit';
import type { ToolContext, ToolName } from './tools';

/**
 * The empty chat: a greeting, a line about what is really waiting, up to three cards and a few things to ask. Everything shown is
 * built from the tools this person may use; a count or a line with nothing true to say is left out.
 */

export type StartIcon = 'calendar' | 'search' | 'bell' | 'clipboard-check' | 'user' | 'check' | 'tasks' | 'list';

export interface StartCard {
  title: string;
  body: string;
  badge: string;
  badgeTone: 'success' | 'neutral' | 'warning';
  icon: StartIcon;
  tint: 'brand' | 'info' | 'warn';
  /** What pressing it asks. */
  prompt: string;
}

export interface StartScreen {
  greeting: string;
  role: string;
  /** Which role colour the header tag takes. A teacher takes the staff colour, as instructors do elsewhere. */
  roleKey: 'owner' | 'admin' | 'staff' | 'viewer';
  bubble: string | null;
  cards: StartCard[];
  chips: Array<{ label: string; icon: StartIcon; prompt: string }>;
  note: string;
  placeholder: string;
}

const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;

function greetingAt(now: Date, timeZone: string): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now));

  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** The next class still to start today. A teacher's services only give them their own classes. */
async function nextClassToday(ctx: ToolContext): Promise<string | null> {
  const { timeZone, clockFormat } = await ctx.campClock();
  const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone });
  const now = ctx.now();
  const later: Class[] = [];
  for (const session of unwrap(await ctx.classes.listSessions(ctx.actor))) {
    later.push(
      ...unwrap(await ctx.classes.listClasses(ctx.actor, session.id)).filter(
        day =>
          day.occurrenceStatus !== 'cancelled' &&
          Date.parse(day.startsAt) > now.getTime() &&
          dayOf.format(new Date(day.startsAt)) === dayOf.format(now),
      ),
    );
  }
  const [next] = later.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));

  return next
    ? `${next.name} starts at ${formatCampTime(next.startsAt, timeZone, clockFormat)} in ${next.location}.`
    : null;
}

/** The page the panel was opened from. It chooses what is offered; every count still comes from the person's own tools. */
export interface StartPage {
  area: 'projects' | 'board' | 'sessions' | 'session';
  boardId?: string;
}

/** Suggestions about the page in front of the person, in place of the camp-wide cards. */
async function pageScreen(ctx: ToolContext, page: StartPage, may: (tool: ToolName) => boolean, canPlan: boolean) {
  const chips: StartScreen['chips'] = [];
  const chip = (when: boolean, label: string, icon: StartIcon, prompt: string) => {
    if (when) {
      chips.push({ label, icon, prompt });
    }
  };
  let bubble: string | null = null;
  let placeholder: string;

  if (page.area === 'projects' || page.area === 'board') {
    const onBoard = page.area === 'board';
    const due = may('tasks.due')
      ? (await dueTasks(ctx)).filter(task => !onBoard || task.boardId === page.boardId).length
      : 0;
    if (due > 0) {
      bubble = `${many(due, 'task is', 'tasks are')} overdue or due soon ${onBoard ? 'on this board' : 'across your projects'}.`;
    }
    const where = onBoard ? 'on this board' : 'across the projects';
    chip(onBoard && may('tasks.list'), 'Summarise this board', 'list', 'Summarise this board');
    chip(may('tasks.due'), 'Due and overdue', 'bell', `Which tasks are overdue or due soon ${where}?`);
    chip(may('tasks.list'), 'Open tasks', 'tasks', `List the open tasks ${where}`);
    chip(may('tasks.create'), 'Add a task', 'check', onBoard ? 'Add a task to this board' : 'Add a task');
    placeholder = onBoard ? 'Ask about this board' : 'Ask about your projects';
  } else {
    const one = page.area === 'session';
    const gaps = !one && may('staffing.gaps') ? (await classesWithoutInstructor(ctx)).length : 0;
    if (gaps > 0) {
      bubble = `${many(gaps, 'class has', 'classes have')} no instructor.`;
    }
    chip(!one && canPlan, 'New session', 'calendar', 'Create a session with classes');
    chip(
      may('classes.list'),
      one ? 'Summarise this session' : 'This week',
      'list',
      one ? 'Summarise this session and its classes' : 'Summarise what is on this week',
    );
    chip(
      may('staffing.gaps'),
      'Missing instructors',
      'user',
      one ? 'Which classes in this session have no instructor?' : 'Which classes have no instructor?',
    );
    chip(one && may('classes.edit'), 'Edit classes', 'calendar', 'Change the classes in this session');
    chip(
      may('placement.summary'),
      'Placement',
      'check',
      one ? 'Who still needs placing in this session?' : 'Where are campers still unplaced?',
    );
    placeholder = one ? 'Ask about this session' : 'Ask about your sessions';
  }

  return { bubble, chips: chips.slice(0, 4), placeholder };
}

export async function startScreen(
  ctx: ToolContext,
  wired: Wired,
  switches: Switches,
  canPlan: boolean,
  page?: StartPage,
): Promise<StartScreen> {
  const may = (tool: ToolName) => toolAllowed(tool, ctx.actor, wired, switches);
  const teacher = isInstructorView(ctx.actor);
  const canChange = canPlan || may('tasks.create') || may('placement.auto');

  const unplaced =
    may('placement.summary') && wired.people ? (await unplacedBySession(ctx)).filter(row => row.unplaced > 0) : [];
  const campers = unplaced.reduce((sum, row) => sum + row.unplaced, 0);
  const gaps = may('staffing.gaps') ? (await classesWithoutInstructor(ctx)).length : 0;
  const due = may('tasks.due') ? (await dueTasks(ctx)).length : 0;
  const waiting = [
    ...(campers > 0 ? [many(campers, 'camper unplaced', 'campers unplaced')] : []),
    ...(gaps > 0 ? [many(gaps, 'class without an instructor', 'classes without an instructor')] : []),
    ...(due > 0 ? [many(due, 'task due', 'tasks due')] : []),
  ];

  const tasks = may('tasks.list');
  const listed = (words: string[]) => new Intl.ListFormat('en', { type: 'disjunction' }).format(words);

  const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

  const cards: StartCard[] = [];
  if (teacher) {
    if (may('classes.list')) {
      cards.push(
        {
          title: 'My classes',
          body: 'Times and rooms for the classes you teach.',
          badge: 'Your classes only',
          badgeTone: 'neutral',
          icon: 'clipboard-check',
          tint: 'info',
          prompt: 'What are my classes?',
        },
        {
          title: 'My week',
          body: 'Classes, rooms and times this week, in camp time.',
          badge: 'Read only',
          badgeTone: 'neutral',
          icon: 'calendar',
          tint: 'brand',
          prompt: 'What are my classes this week?',
        },
      );
    }
    if (due > 0) {
      cards.push({
        title: 'What needs me',
        body: `${many(due, 'task', 'tasks')} overdue or due soon.`,
        badge: 'Only what your role can see',
        badgeTone: 'warning',
        icon: 'bell',
        tint: 'warn',
        prompt: 'Which tasks are overdue or due soon?',
      });
    }
  } else {
    if (canChange) {
      cards.push({
        title: 'Set something up',
        body: `${sentence(
          listed([
            ...(canPlan ? ['A session', 'classes'] : []),
            ...(may('groups.save') ? ['groups', 'rooms'] : []),
            ...(may('tasks.create') ? ['a task'] : []),
          ]),
        )}. You review it before anything is saved.`,
        badge: 'Asks before creating',
        badgeTone: 'success',
        icon: 'calendar',
        tint: 'brand',
        prompt: 'What can you set up for me?',
      });
    }
    if (may('classes.list') || may('tasks.list')) {
      cards.push({
        title: 'Find something out',
        body: `${[
          ...(may('classes.list') ? ['What is on this week'] : []),
          ...(may('attendance.now') ? ['who is on site'] : []),
          ...(tasks ? ['what is overdue'] : []),
        ].join(', ')}.`,
        badge: 'Read only',
        badgeTone: 'neutral',
        icon: 'search',
        tint: 'info',
        prompt: 'What is on this week?',
      });
    }
    if (waiting.length > 0) {
      cards.push({
        title: 'Sort out what needs you',
        body: `${waiting.join(', ')}.`,
        badge: `${waiting.length} need you`,
        badgeTone: 'warning',
        icon: 'bell',
        tint: 'warn',
        prompt: 'What needs my attention?',
      });
    }
  }

  const chips: StartScreen['chips'] = [];
  const chip = (when: boolean, label: string, icon: StartIcon, prompt: string) => {
    if (when) {
      chips.push({ label, icon, prompt });
    }
  };
  chip(canPlan, 'New session', 'calendar', 'Create a session with classes');
  const [first] = unplaced;
  if (first) {
    chip(may('placement.auto'), 'Place campers', 'user', `Place the unplaced campers in ${first.name}`);
  }
  chip(teacher && may('classes.list'), 'My week', 'calendar', 'What are my classes this week?');
  chip(may('attendance.now'), "Who's on site", 'check', 'Who is on site now?');
  chip(may('tasks.list'), 'Tasks', 'tasks', 'List the open tasks');
  chip(!teacher && may('classes.list'), 'Summarise the week', 'list', 'Summarise what is on this week');

  const bubble = teacher
    ? may('classes.list')
      ? await nextClassToday(ctx)
      : null
    : waiting.length > 0
      ? `${many(waiting.length, 'thing needs', 'things need')} you today. Want to start there?`
      : null;
  const { timeZone } = await ctx.campClock();
  const roleName = { owner: 'Owner', admin: 'Admin', staff: 'Staff', viewer: 'Viewer' }[ctx.actor.role];

  const screen: StartScreen = {
    greeting: greetingAt(ctx.now(), timeZone),
    role: `${teacher ? 'Teacher' : roleName}${canChange ? '' : ' · read only'}`,
    roleKey: teacher ? 'staff' : ctx.actor.role,
    bubble,
    cards: cards.slice(0, 3),
    chips: chips.slice(0, 5),
    note: canChange ? 'Ask Buxa uses AI. You confirm any changes.' : 'Ask Buxa uses AI. It only sees what you can.',
    placeholder: `Ask about ${
      listed([
        ...(teacher ? ['your classes'] : may('sessions.list') ? ['sessions'] : []),
        ...(may('people.staff') ? ['people'] : []),
        ...(may('attendance.now') ? ['attendance'] : []),
        ...(tasks ? ['tasks'] : []),
      ]) || 'your camp'
    }`,
  };

  return page ? { ...screen, cards: [], ...(await pageScreen(ctx, page, may, canPlan)) } : screen;
}
