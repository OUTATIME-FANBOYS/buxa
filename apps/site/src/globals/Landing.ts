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
        { name: 'image', type: 'upload', relationTo: 'media' },
      ],
    },
    {
      name: 'features',
      type: 'array',
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'description', type: 'textarea', required: true },
      ],
    },
    {
      name: 'callToAction',
      type: 'group',
      fields: [{ name: 'heading', type: 'text' }, { name: 'body', type: 'textarea' }, link('button')],
    },
  ],
};
