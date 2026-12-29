import type { Pricing } from '../payload-types';

/** Placeholder tiers and questions. None of these are real prices or commitments. */
export const pricingSeed: Omit<Pricing, 'id'> = {
  heading: 'Pricing',
  intro: 'Placeholder tiers. Prices are not decided yet.',
  tiers: ['Starter', 'Camp', 'Organisation'].map(name => ({
    name,
    price: 'TBD',
    period: 'per month',
    description: 'Placeholder description.',
    features: [{ text: 'Placeholder feature one' }, { text: 'Placeholder feature two' }],
    highlighted: name === 'Camp',
    cta: { label: 'Coming soon', href: '#' },
  })),
  faq: [{ question: 'Are these prices final?', answer: 'No. This is placeholder copy.' }],
};
