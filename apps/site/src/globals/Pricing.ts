import type { GlobalConfig } from 'payload';

import { anyone, signedIn } from '../access';
import { link } from '../fields/link';

export const Pricing: GlobalConfig = {
  slug: 'pricing',
  label: 'Pricing page',
  access: { read: anyone, update: signedIn },
  fields: [
    { name: 'heading', type: 'text', required: true },
    { name: 'intro', type: 'textarea' },
    {
      name: 'tiers',
      type: 'array',
      fields: [
        { name: 'name', type: 'text', required: true },
        // Text, not numbers: a price can be "Free" or "Contact us".
        { name: 'price', type: 'text', required: true },
        { name: 'period', type: 'text' },
        { name: 'description', type: 'textarea' },
        { name: 'features', type: 'array', fields: [{ name: 'text', type: 'text', required: true }] },
        { name: 'highlighted', type: 'checkbox', defaultValue: false },
        link('cta'),
      ],
    },
    {
      name: 'faq',
      label: 'FAQ',
      type: 'array',
      fields: [
        { name: 'question', type: 'text', required: true },
        { name: 'answer', type: 'textarea', required: true },
      ],
    },
  ],
};
