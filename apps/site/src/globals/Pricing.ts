import type { Field, GlobalConfig } from 'payload';

import { anyone, signedIn } from '../access';
import { link } from '../fields/link';

/** A whole, non-negative figure that the page formats itself. */
const figure = (name: string, label: string): Field => ({ name, label, type: 'number', required: true, min: 0 });

export const Pricing: GlobalConfig = {
  slug: 'pricing',
  label: 'Pricing page',
  access: { read: anyone, update: signedIn },
  fields: [
    { name: 'heading', type: 'text', required: true },
    { name: 'intro', type: 'textarea' },
    { name: 'badge', label: 'Label above the heading', type: 'text' },
    { name: 'savingNote', label: 'Yearly saving note', type: 'text' },
    {
      name: 'tiers',
      label: 'Plans',
      type: 'array',
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'description', type: 'textarea' },
        figure('yearlyPrice', 'USD per month when billed yearly (the yearly total is 12 times this)'),
        figure('monthlyPrice', 'USD per month when paid month to month'),
        figure('campers', 'Campers a year'),
        figure('staffLogins', 'Staff logins'),
        figure('assistantQuestions', 'Ask Buxa questions a month (0 means no Ask Buxa)'),
        { name: 'featuresLead', label: 'Line above the features', type: 'text' },
        { name: 'features', type: 'array', fields: [{ name: 'text', type: 'text', required: true }] },
        { name: 'notIncluded', label: 'What this plan leaves out', type: 'text' },
        { name: 'highlighted', type: 'checkbox', defaultValue: false },
        link('cta'),
      ],
    },
    { name: 'limitsNote', label: 'Note under the plans', type: 'textarea' },
    {
      name: 'largerCamps',
      type: 'group',
      fields: [{ name: 'text', type: 'text' }, link('contact')],
    },
    {
      name: 'comparison',
      label: 'Comparison table: features',
      type: 'array',
      // Campers, staff logins, families and Ask Buxa rows come from the plans themselves.
      fields: [
        { name: 'feature', type: 'text', required: true },
        {
          name: 'fromPlan',
          label: 'First plan that includes it (1 is the first plan above; every later plan has it too)',
          type: 'number',
          required: true,
          min: 1,
        },
      ],
    },
    {
      name: 'planned',
      label: 'Planned, not built yet',
      type: 'array',
      fields: [{ name: 'text', type: 'text', required: true }],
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
