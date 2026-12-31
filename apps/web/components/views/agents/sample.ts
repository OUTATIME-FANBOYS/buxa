/* Sample data for the agent screens. No agent exists yet. No real person, and no child's name, appears here. */

export type AgentState = 'ready' | 'waiting' | 'done' | 'problem';

export interface Agent {
  name: string;
  trigger: string;
  state: AgentState;
}

export interface Team {
  name: string;
  handles: string;
  agents: readonly Agent[];
}

export const TEAMS: readonly Team[] = [
  {
    name: 'Registration',
    handles: 'New sign-ups and changes',
    agents: [
      { name: 'Quote and enrolment', trigger: 'A new registration', state: 'ready' },
      { name: 'Waitlist offer', trigger: 'A place is freed', state: 'waiting' },
    ],
  },
  {
    name: 'Operations',
    handles: 'Sessions, rooms and staff',
    agents: [
      { name: 'Session drafter', trigger: 'A brief from an admin', state: 'done' },
      { name: 'Room clash check', trigger: 'A session is saved', state: 'problem' },
    ],
  },
  {
    name: 'Family questions',
    handles: 'Status and date questions',
    agents: [{ name: 'Reply drafter', trigger: 'A question by email', state: 'ready' }],
  },
];

export interface Rule {
  id: number;
  text: string;
  agent: string;
}

export const RULES: readonly Rule[] = [
  { id: 1, text: 'A refund needs an owner to approve it, with no exceptions', agent: 'Quote and enrolment' },
  { id: 2, text: 'Write to the guardian, never to a child', agent: 'Reply drafter' },
  { id: 3, text: 'Offer a freed place to the waitlist in the order people joined', agent: 'Waitlist offer' },
  { id: 4, text: 'Never put the art studio and pottery in the same room', agent: 'Room clash check' },
];

export const AGENT_NAMES: readonly string[] = TEAMS.flatMap(team => team.agents.map(agent => agent.name));

/** The run shown on the third tab: the steps before the one that needs a person, that one, and what follows. */
export const RUN = {
  title: 'Quote and enrolment · Registration 1042',
  request: 'A family asks to add Trail Explorers on Mondays.',
  done: [
    { text: 'Read the registration form', system: 'Registrations' },
    { text: 'Checked the guardian’s email address', system: 'People' },
  ],
  asks: {
    text: 'Enrol in Trail Explorers',
    system: 'Classes',
    concern: 'It overlaps Swim Stars on Mondays.',
    correction: 'Enrol in Trail Explorers on Wednesdays instead',
  },
  next: { text: 'Send the confirmation email', system: 'Email' },
} as const;
