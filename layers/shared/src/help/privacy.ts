import type { HelpSectionContent } from './types';

export const PRIVACY_SECTION: HelpSectionContent = {
  id: 'privacy',
  title: 'Privacy and children’s data',
  intro: [
    'Many people on this app are children. Treat their details with care, every time you export, import or share them.',
  ],
  subsections: [
    {
      heading: 'Who may see children’s data',
      paragraphs: [
        'Only staff who need a child’s details for their job should see them, such as the people checking children in and out.',
        'Do not forward an export to anyone who does not need it.',
      ],
    },
    {
      heading: 'Never put these in a file',
      paragraphs: [
        'Do not put these in any export, import, note or email: medical notes, allergy details, photos, home addresses or government ID numbers.',
        'The import and a person’s details have no fields for them. Registration forms can still collect them: see below.',
      ],
    },
    {
      heading: 'What registration forms can hold',
      paragraphs: [
        'A registration form can ask its own questions and ask for document uploads. The answers and files can include health records, such as an immunization form, so ask only for what your camp needs.',
        'The app encrypts the answers and uploaded files before it stores them. Files you attach to a form for families are not encrypted.',
        'Nothing deletes them automatically, and deleting a person does not delete their registrations. An admin or owner can delete a registration, which removes its answers and files. Withdraw a confirmed registration first if it still has enrolments.',
      ],
    },
    {
      heading: 'Keep files safe',
      steps: [
        'Save an export only where your camp keeps staff files.',
        'Delete your copy when you no longer need it.',
        'Keep the Note column to facts about the visit, not health information.',
      ],
    },
  ],
};
