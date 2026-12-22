import { isInstructorView } from '@buxa/domain';
import { classesWithoutInstructor, dueTasks, unplacedBySession } from './areaTools';
import { toolAllowed, type Wired } from './catalogue';
import type { Switches } from './switches';
import type { ToolContext, ToolName } from './tools';

/**
 * The empty chat: up to three things that need attention, counted by the server, and a few things to ask. A card or a suggestion
 * whose tool the person may not use is left out, and so is a card with nothing to report.
 */

export interface StartCard {
  title: string;
  /** What pressing it asks. */
  prompt: string;
}

export interface StartScreen {
  cards: StartCard[];
  chips: string[];
}

const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;

export async function startScreen(
  ctx: ToolContext,
  wired: Wired,
  switches: Switches,
  canPlan: boolean,
): Promise<StartScreen> {
  const may = (tool: ToolName) => toolAllowed(tool, ctx.actor, wired, switches);
  const cards: StartCard[] = [];

  if (may('placement.summary') && wired.people) {
    const sessions = (await unplacedBySession(ctx)).filter(row => row.unplaced > 0);
    const total = sessions.reduce((sum, row) => sum + row.unplaced, 0);
    const [first] = sessions;
    if (first) {
      cards.push({
        title: many(total, 'camper unplaced', 'campers unplaced'),
        prompt: may('placement.auto')
          ? `Place the unplaced campers in ${first.name}`
          : 'Which sessions have campers without a group?',
      });
    }
  }
  if (may('staffing.gaps')) {
    const gaps = await classesWithoutInstructor(ctx);
    if (gaps.length > 0) {
      cards.push({
        title: many(gaps.length, 'class without an instructor', 'classes without an instructor'),
        prompt: 'Which classes have no instructor?',
      });
    }
  }
  if (may('tasks.due')) {
    const tasks = await dueTasks(ctx);
    if (tasks.length > 0) {
      cards.push({
        title: many(tasks.length, 'task overdue or due soon', 'tasks overdue or due soon'),
        prompt: 'Which tasks are overdue or due soon?',
      });
    }
  }

  const chips = [
    ...(canPlan ? ['Create a session with classes'] : []),
    ...(may('classes.list')
      ? [isInstructorView(ctx.actor) ? 'What are my classes this week?' : 'What classes are on this week?']
      : []),
    ...(may('sessions.list') && !canPlan ? ['List the sessions'] : []),
    ...(may('tasks.list') ? ['List the open tasks'] : []),
    ...(may('attendance.now') ? ['Who is on site now?'] : []),
  ];

  return { cards: cards.slice(0, 3), chips: chips.slice(0, 4) };
}

export const emptyStart = (): StartScreen => ({ cards: [], chips: [] });
