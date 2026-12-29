import type { Landing } from '../payload-types';

/** Placeholder: replace with the real demo address at /admin. */
const demo = { label: 'Ask for a demo', href: 'mailto:demo@example.com' };

/** Starting copy for the landing page. Say only what the app does today. */
export const landingSeed: Omit<Landing, 'id'> = {
  hero: {
    heading: 'Camp software that knows who each child can go home with',
    subheading:
      'Buxa is camp management software for camp directors and their staff: check-in and pick-up, sessions and groups, registration and the team’s tasks in one place.',
    primaryCta: demo,
    secondaryCta: { label: 'See pricing', href: '/pricing' },
    visualCaption: 'Pick-up, drawn for this page. Not a screenshot; the names are made up.',
  },
  features: [
    {
      title: 'Check-in and pick-up',
      description:
        'Scan a QR badge or search by name. A child is checked out to a guardian who is allowed to pick them up.',
      points: [
        { text: 'An on-site list of everyone who is checked in' },
        { text: 'Lost badge? Reissue it, and the old one stops working' },
        { text: 'An attendance log you can filter and export as CSV' },
      ],
      visual: 'checkin',
    },
    {
      title: 'Sessions, classes and groups',
      description:
        'Plan each session with its classes, groups and rooms. Give a group a capacity and a staff ratio, and Buxa checks both as you place campers.',
      points: [
        { text: 'Age ranges for classes and groups' },
        { text: 'Registration forms with your own questions and documents' },
        { text: 'Seat holds and waitlists' },
      ],
      visual: 'groups',
    },
    {
      title: 'Task boards and calendar',
      description: 'The work behind the camp day lives beside the roster, not in another app.',
      points: [
        { text: 'My tasks, projects and boards for your team' },
        { text: 'A calendar of what is due' },
        { text: 'Share a project to view or to edit' },
      ],
      visual: 'tasks',
    },
    {
      title: 'Ask Buxa',
      description:
        'An assistant that answers questions about your camp and drafts changes. A change happens only after a person confirms it.',
      points: [
        { text: 'Off until the camp owner turns it on' },
        { text: 'Switch it on or off by role and by area' },
        { text: 'Messages to parents are drafted as text, never sent' },
      ],
      visual: 'assistant',
    },
    {
      title: 'Parent portal',
      description: 'A guardian’s view of their own children: schedule, attendance, badge and contact details.',
      status: 'Built, not yet open to families',
      visual: 'parent',
    },
  ],
  illustrationNote: 'Illustration with made-up data',
  callToAction: {
    heading: 'See it with your camp day in mind',
    body: 'Tell us how your camp runs and we will show you the parts that matter to you. Buxa does not take online payments yet.',
    button: demo,
  },
};
