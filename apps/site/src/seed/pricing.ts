import type { Pricing } from '../payload-types';

/** Where "Ask for a demo" goes. A placeholder: set the real address at /admin. */
const demo = { label: 'Ask for a demo', href: 'https://example.com/demo' };

/** The approved early-access plans. Every line can be edited at /admin. */
export const pricingSeed: Omit<Pricing, 'id'> = {
  heading: 'Pricing',
  intro: 'Three plans, sized by how many campers you have and how many staff sign in. Families are never counted.',
  badge: 'Early-access pricing',
  savingNote: 'Save about 17%',
  tiers: [
    {
      name: 'Core',
      description: 'Records, the front gate and families, for a smaller camp.',
      yearlyPrice: 49,
      monthlyPrice: 59,
      campers: 150,
      staffLogins: 25,
      assistantQuestions: 0,
      featuresLead: 'Includes',
      features: [
        { text: 'People and household records' },
        { text: 'Check-in and pick-up safety with QR badges' },
        { text: 'Sessions, classes and groups' },
        { text: 'Parent portal (not yet open to families)' },
      ],
      notIncluded: 'No task boards, calendar or Ask Buxa.',
      highlighted: false,
      cta: demo,
    },
    {
      name: 'Camp',
      description: 'For a camp that also plans its staff work in Buxa.',
      yearlyPrice: 129,
      monthlyPrice: 155,
      campers: 500,
      staffLogins: 75,
      assistantQuestions: 200,
      featuresLead: 'Everything in Core, plus',
      features: [{ text: 'Task boards and calendar' }],
      highlighted: true,
      cta: demo,
    },
    {
      name: 'Large',
      description: 'For a big camp with more campers, more staff and more questions.',
      yearlyPrice: 249,
      monthlyPrice: 299,
      campers: 1500,
      staffLogins: 200,
      assistantQuestions: 1000,
      featuresLead: 'Everything in Camp, with higher limits',
      features: [],
      highlighted: false,
      cta: demo,
    },
  ],
  limitsNote:
    'Parents and families are unlimited and never count as staff logins. You can list and check in all your staff; the limit is only on the people who sign in.',
  largerCamps: {
    text: 'More campers or staff than Large allows?',
    contact: { label: 'Contact us', href: 'https://example.com/contact' },
  },
  comparison: [
    { feature: 'People and household records', fromPlan: 1 },
    { feature: 'Check-in and pick-up safety with QR badges', fromPlan: 1 },
    { feature: 'Sessions, classes and groups', fromPlan: 1 },
    { feature: 'Parent portal (not yet open to families)', fromPlan: 1 },
    { feature: 'Task boards and calendar', fromPlan: 2 },
  ],
  planned: [{ text: 'Online payments' }, { text: 'Fuller messaging' }, { text: 'Medical forms' }],
  faq: [
    {
      question: 'What counts as a staff login?',
      answer:
        'A staff member who signs in to Buxa. Staff who never sign in can still be listed and checked in, and do not count. Parents and families never count.',
    },
    {
      question: 'What is Ask Buxa?',
      answer:
        'An assistant inside Buxa. It answers questions about your camp and can propose changes, which a person then applies or leaves. It is in the Camp and Large plans, with a monthly number of questions.',
    },
    {
      question: 'Can families pay online through Buxa?',
      answer: 'Not yet. Online payments are planned but not built.',
    },
    {
      question: 'How are we billed for Buxa?',
      answer: 'By invoice, either yearly or month to month. Paying yearly costs less per month.',
    },
    {
      question: 'What does early-access pricing mean?',
      answer: 'Buxa is new. These are its first prices, and they may change as it grows.',
    },
  ],
};
