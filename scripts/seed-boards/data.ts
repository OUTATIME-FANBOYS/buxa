/**
 * The mock staff boards for development. Fictional, and free of anything a child or guardian could be identified by: task text is
 * staff work only (the privacy rule in migration 0002). Assignees and members are picked by position from the camp's people, so the
 * seed works for any camp. Dates are offsets from the day the seed runs.
 *
 * SEED_MARKER tags every row the seed creates (migration 0009). The reset deletes rows with this tag and no others.
 */
export const SEED_MARKER = 'mock-boards-v1';

export interface SeedSubtask {
  title: string;
  done: boolean;
}

export interface SeedTask {
  column: string; // the name of a column on the board; a done column sets the task's completion
  title: string;
  description?: string;
  priority?: 'low' | 'medium' | 'high' | 'critical';
  /** Index into the camp's people (sorted by name). Omitted for an unassigned task. */
  assignee?: number;
  /** Days from today. */
  startInDays?: number;
  dueInDays?: number;
  subtasks?: SeedSubtask[];
  comments?: string[];
}

export interface SeedBoard {
  name: string;
  description: string;
  /** Days from today, or omitted for no deadline. */
  deadlineInDays?: number;
  /** How many camp people beyond the creator to add as members (taken from the front of the sorted list). */
  extraMembers: number;
  tasks: SeedTask[];
}

export const SEED_BOARDS: readonly SeedBoard[] = [
  {
    name: 'Summer 2027 Registration',
    description: 'Opening registration, checking enrolments and the waitlist for the summer camp.',
    deadlineInDays: 60,
    extraMembers: 2,
    tasks: [
      {
        column: 'Backlog',
        title: 'Review the early-bird pricing',
        priority: 'low',
        dueInDays: 30,
      },
      {
        column: 'To Do',
        title: 'Confirm the registration form wording',
        description: 'Check the form text with the camp director before it goes live.',
        priority: 'high',
        assignee: 0,
        startInDays: 1,
        dueInDays: 5,
        subtasks: [
          { title: 'Read the draft', done: true },
          { title: 'Send comments back', done: false },
        ],
      },
      {
        column: 'In Progress',
        title: 'Set the waitlist rules',
        priority: 'medium',
        assignee: 1,
        startInDays: 0,
        dueInDays: 10,
        comments: ['Waitlist promotion happens when a place frees up. Agreed on Tuesday.'],
      },
      {
        column: 'In Review',
        title: 'Check session capacities',
        priority: 'medium',
        assignee: 0,
        dueInDays: 3,
      },
      {
        column: 'Done',
        title: 'Publish the opening date',
        priority: 'critical',
        assignee: 0,
        dueInDays: -2,
      },
    ],
  },
  {
    name: 'Facilities and Safety',
    description: 'Site checks, equipment and the safety paperwork the camp needs before opening.',
    deadlineInDays: 45,
    extraMembers: 1,
    tasks: [
      {
        column: 'To Do',
        title: 'Inspect the swimming area fencing',
        priority: 'critical',
        assignee: 0,
        dueInDays: 7,
        subtasks: [
          { title: 'Book the inspector', done: false },
          { title: 'Photograph the gates', done: false },
        ],
      },
      {
        column: 'Backlog',
        title: 'Replace the first-aid kit contents',
        priority: 'high',
        dueInDays: 20,
      },
      {
        column: 'In Progress',
        title: 'Order the sports equipment',
        priority: 'medium',
        assignee: 0,
        startInDays: -3,
        dueInDays: 14,
      },
      {
        column: 'Done',
        title: 'Renew the site insurance certificate',
        priority: 'high',
        assignee: 0,
        dueInDays: -10,
      },
    ],
  },
  {
    name: 'Staff Hiring',
    description: 'Recruiting the summer team: interviews, references and onboarding.',
    extraMembers: 0,
    tasks: [
      {
        column: 'Backlog',
        title: 'Draft the role descriptions',
        priority: 'medium',
        dueInDays: 12,
      },
      {
        column: 'In Progress',
        title: 'Interview the lifeguard applicants',
        priority: 'high',
        assignee: 0,
        startInDays: 0,
        dueInDays: 4,
        comments: ['Two interviews booked for Thursday.'],
      },
      {
        column: 'Done',
        title: 'Post the job advert',
        priority: 'low',
        dueInDays: -20,
      },
    ],
  },
];
