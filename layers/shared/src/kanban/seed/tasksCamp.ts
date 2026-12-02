import { PROJECT, TASK_TITLE, USER } from './ids';
import { doneSpec, spec, type TaskSpec } from './taskBuilder';

const { rosa, tom, hannah, sam, nia } = USER;

const facilities = (): TaskSpec[] => {
  const F = PROJECT.facilities;

  return [
    spec({
      project: F,
      slot: 0,
      title: 'Shade structure for the archery field',
      priority: 'medium',
      who: tom,
      start: null,
      due: 35,
    }),
    spec({
      project: F,
      slot: 0,
      title: 'Repaint dining hall trim',
      priority: 'low',
      who: rosa,
      start: null,
      due: null,
    }),
    spec({
      project: F,
      slot: 1,
      title: 'Order replacement life jackets',
      priority: 'high',
      who: tom,
      start: null,
      due: 8,
      extras: {
        subs: [
          ['Count current stock', false],
          ['Get supplier quotes', false],
        ],
      },
    }),
    spec({
      project: F,
      slot: 1,
      title: 'Campfire wood delivery schedule',
      priority: 'low',
      who: sam,
      start: null,
      due: 12,
    }),
    spec({
      project: F,
      slot: 1,
      title: 'Bus route plan for camper transport',
      priority: 'high',
      who: undefined,
      start: null,
      due: 10,
    }),
    spec({
      project: F,
      slot: 2,
      title: 'First-aid kit audit across all cabins',
      priority: 'critical',
      who: rosa,
      start: -5,
      due: 3,
      extras: {
        subs: [
          ['Cabins 1 to 6', true],
          ['Cabins 7 to 12', false],
          ['Waterfront and lodge kits', false],
        ],
        comments: [[hannah, 'Please restock the epinephrine auto-injectors first.']],
      },
    }),
    spec({ project: F, slot: 2, title: 'Archery range inspection', priority: 'medium', who: tom, start: -2, due: 4 }),
    spec({ project: F, slot: 3, title: TASK_TITLE.smokeAlarms, priority: 'medium', who: rosa, start: -9, due: -3 }),
    doneSpec({
      project: F,
      title: 'Book county health inspection',
      priority: 'high',
      who: tom,
      finishedDaysAgo: -14,
      createdOffset: 16,
    }),
    doneSpec({
      project: F,
      title: 'Walk-through of all cabins',
      priority: 'medium',
      who: hannah,
      finishedDaysAgo: -9,
      createdOffset: 19,
    }),
    doneSpec({
      project: F,
      title: 'Replace dock boards',
      priority: 'low',
      who: sam,
      finishedDaysAgo: -7,
      createdOffset: 11,
    }),
  ];
};

const staffing = (): TaskSpec[] => {
  const S = PROJECT.staffing;

  return [
    spec({
      project: S,
      slot: 0,
      title: 'Plan counsellor reunion evening',
      priority: 'low',
      who: hannah,
      start: null,
      due: 25,
    }),
    spec({
      project: S,
      slot: 1,
      title: 'Recruit lifeguards for the waterfront',
      priority: 'high',
      who: sam,
      start: null,
      due: 5,
    }),
    spec({ project: S, slot: 1, title: 'Order staff t-shirts', priority: 'medium', who: nia, start: null, due: 7 }),
    spec({
      project: S,
      slot: 2,
      title: 'Lifeguard certification renewals',
      priority: 'critical',
      who: tom,
      start: -3,
      due: 0,
      extras: {
        subs: [
          ['Collect current certificates', true],
          ['Book recertification day', false],
          ['Confirm CPR course dates', false],
        ],
      },
    }),
    spec({
      project: S,
      slot: 2,
      title: TASK_TITLE.trainingBudget,
      priority: 'high',
      who: hannah,
      start: -4,
      due: -1,
      extras: {
        comments: [[rosa, 'The board wants the split by training day.']],
      },
    }),
    spec({
      project: S,
      slot: 3,
      title: 'Write counsellor training schedule',
      priority: 'medium',
      who: rosa,
      start: -7,
      due: 1,
    }),
    doneSpec({
      project: S,
      title: 'Review applications from returning staff',
      priority: 'medium',
      who: hannah,
      finishedDaysAgo: -11,
      createdOffset: 13,
    }),
    doneSpec({
      project: S,
      title: 'Finalise job titles and pay bands',
      priority: 'low',
      who: rosa,
      finishedDaysAgo: -8,
      createdOffset: 8,
    }),
  ];
};

const comms = (): TaskSpec[] => {
  const C = PROJECT.comms;

  return [
    spec({
      project: C,
      slot: 0,
      title: 'Packing list and what-to-bring guide',
      priority: 'low',
      who: nia,
      start: null,
      due: 20,
    }),
    spec({
      project: C,
      slot: 1,
      title: 'Newsletter: meet the 2027 staff',
      priority: 'medium',
      who: nia,
      start: null,
      due: 14,
    }),
    spec({
      project: C,
      slot: 2,
      title: 'Parent information evening slides',
      priority: 'high',
      who: hannah,
      start: -3,
      due: 4,
    }),
    spec({
      project: C,
      slot: 2,
      title: 'Announce bus routes and pick-up times',
      priority: 'high',
      who: tom,
      start: -5,
      due: -1,
    }),
    spec({ project: C, slot: 3, title: 'Update the FAQ page', priority: 'medium', who: nia, start: -4, due: 1 }),
    doneSpec({
      project: C,
      title: 'Welcome email template',
      priority: 'low',
      who: nia,
      finishedDaysAgo: -10,
      createdOffset: 12,
    }),
  ];
};

const programme = (): TaskSpec[] => {
  const P = PROJECT.programme;

  return [
    spec({
      project: P,
      slot: 0,
      title: 'End-of-summer talent show plan',
      priority: 'low',
      who: sam,
      start: null,
      due: 55,
    }),
    spec({ project: P, slot: 1, title: 'Tie-dye supplies order', priority: 'medium', who: sam, start: null, due: 6 }),
    spec({
      project: P,
      slot: 1,
      title: 'Allergy-free snack supplier',
      priority: 'high',
      who: tom,
      start: null,
      due: 4,
      extras: {
        desc: 'Shortlist two suppliers for nut-free and gluten-free snacks. Ask each for ingredient lists and delivery times.',
      },
    }),
    spec({
      project: P,
      slot: 2,
      title: 'Cabin assignments for week one',
      priority: 'high',
      who: hannah,
      start: -3,
      due: 3,
      extras: {
        subs: [
          ['Group by age and friend requests', true],
          ['Check medical and dietary notes', false],
          ['Share with counsellors', false],
        ],
      },
    }),
    spec({
      project: P,
      slot: 2,
      title: 'Archery safety briefing and curriculum',
      priority: 'medium',
      who: sam,
      start: -2,
      due: 5,
    }),
    spec({ project: P, slot: 3, title: 'Rainy-day activity plan', priority: 'medium', who: sam, start: -6, due: -2 }),
    doneSpec({
      project: P,
      title: 'Canoe and kayak fleet inspection',
      priority: 'medium',
      who: tom,
      finishedDaysAgo: -10,
      createdOffset: 12,
    }),
  ];
};

export const campTasks = (): TaskSpec[] => [...facilities(), ...staffing(), ...comms(), ...programme()];
