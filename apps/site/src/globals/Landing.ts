import type { GlobalConfig } from 'payload';

import { anyone, signedIn } from '../access';
import { link } from '../fields/link';

export const Landing: GlobalConfig = {
  slug: 'landing',
  label: 'Landing page',
  access: { read: anyone, update: signedIn },
  fields: [
    {
      name: 'hero',
      type: 'group',
      fields: [
        { name: 'heading', type: 'text', required: true },
        { name: 'subheading', type: 'textarea' },
        link('primaryCta'),
        link('secondaryCta'),
        {
          name: 'image',
          type: 'upload',
          relationTo: 'media',
          admin: { description: 'Replaces the drawn pick-up screen.' },
        },
        { name: 'visualCaption', type: 'text', admin: { description: 'Shown under the pick-up screen or the image.' } },
      ],
    },
    {
      name: 'features',
      type: 'array',
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'description', type: 'textarea', required: true },
        { name: 'points', type: 'array', fields: [{ name: 'text', type: 'text', required: true }] },
        {
          name: 'status',
          type: 'text',
          admin: { description: 'A short note on availability. Leave empty if everyone can use it.' },
        },
        {
          name: 'visual',
          type: 'select',
          admin: { description: 'A drawing with made-up data, shown beside the text.' },
          options: [
            { label: 'Badge check-in', value: 'checkin' },
            { label: 'Groups and ratios', value: 'groups' },
            { label: 'Boards and calendar', value: 'tasks' },
            { label: 'Ask Buxa', value: 'assistant' },
            { label: 'Parent portal', value: 'parent' },
          ],
        },
      ],
    },
    { name: 'illustrationNote', type: 'text', admin: { description: 'Shown under each feature drawing.' } },
    {
      name: 'callToAction',
      type: 'group',
      fields: [{ name: 'heading', type: 'text' }, { name: 'body', type: 'textarea' }, link('button')],
    },
  ],
};
