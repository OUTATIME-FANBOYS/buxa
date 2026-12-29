import type { GroupField } from 'payload';

/** A button or link: its text and where it goes. */
export const link = (name: string): GroupField => ({
  name,
  type: 'group',
  fields: [
    { name: 'label', type: 'text' },
    { name: 'href', type: 'text' },
  ],
});
