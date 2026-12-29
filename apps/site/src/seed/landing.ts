import type { Landing } from '../payload-types';

/** Placeholder copy for the landing page. */
export const landingSeed: Omit<Landing, 'id'> = {
  hero: {
    heading: 'Run your camp from one place',
    subheading: 'Placeholder copy. Buxa covers check-in and pick-up, sessions, families and staff tasks.',
    primaryCta: { label: 'See pricing', href: '/pricing' },
    secondaryCta: { label: 'What it does', href: '#features' },
  },
  features: [
    {
      title: 'Check-in and pick-up',
      description: 'Scan a badge or search by name. Children leave with an allowed guardian.',
    },
    { title: 'Sessions and groups', description: 'Plan sessions, classes, groups and rooms, with waitlists.' },
    { title: 'Parent portal', description: 'Guardians see their children, schedules, attendance and badges.' },
    { title: 'Boards and tasks', description: 'Staff plan their work on boards and a calendar.' },
    {
      title: 'Ask Buxa',
      description: 'An assistant that answers questions and proposes changes for a person to apply.',
    },
  ],
  callToAction: {
    heading: 'Ready for next season?',
    body: 'Placeholder copy.',
    button: { label: 'See pricing', href: '/pricing' },
  },
};
