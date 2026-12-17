import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  MEMBER_OPTIONS,
  authorize,
  type Actor,
  type MemberOption,
  type Resource,
  type Role,
} from '../src/permissions';

/**
 * Characterization test: pins what `authorize` decides today for every access level, teaching-view option set, archive state and
 * class-assignment scope, against every action. It is a snapshot of current behaviour, not a statement of the target model
 * (docs/ROLES.md). The v0.7 refactor must leave this snapshot unchanged, or the change in access must be reviewed and the
 * snapshot updated on purpose.
 */

const ORG = 'org-characterization';

type Who = { label: string; actor: Actor };

const roles: readonly Role[] = ['owner', 'admin', 'staff', 'viewer'];

const optionSets: readonly (readonly MemberOption[])[] = [
  [],
  ['instructor.check_in_out'],
  ['projects.read'],
  ['instructor.check_in_out', 'projects.read'],
];

const people: Who[] = [];

for (const role of roles) {
  for (const archived of [false, true]) {
    people.push({
      label: `${role}${archived ? ' archived' : ''}`,
      actor: { userId: `u-${role}`, orgId: ORG, role, archived },
    });
  }
  // A staff or admin instructor keeps their staff or admin grants; only a viewer instructor is in the instructor view.
  people.push({ label: `${role} instructor`, actor: { userId: `u-${role}-i`, orgId: ORG, role, instructor: true } });
}

for (const options of optionSets) {
  people.push({
    label: `viewer instructor options=[${options.join(',')}]`,
    actor: { userId: 'u-viewer-t', orgId: ORG, role: 'viewer', instructor: true, options },
  });
}

const resources: readonly { label: string; res: Resource }[] = [
  { label: 'none', res: {} },
  { label: 'own org, assigned', res: { orgId: ORG, assignedToClass: true } },
  { label: 'own org, not assigned', res: { orgId: ORG, assignedToClass: false } },
];

const verdict = (actor: Actor, action: (typeof ACTIONS)[number], res: Resource): string => {
  const decision = authorize(actor, action, res);

  return decision.allow ? 'allow' : `deny:${decision.reason}`;
};

describe('access matrix (characterization)', () => {
  it('pins every action for every access level, teaching option set, archive state and scope', () => {
    const lines: string[] = [];
    for (const { label, actor } of people) {
      for (const { label: resLabel, res } of resources) {
        for (const action of ACTIONS) {
          lines.push(`${label} | ${resLabel} | ${action} | ${verdict(actor, action, res)}`);
        }
      }
    }

    expect(lines.join('\n')).toMatchSnapshot();
  });

  it('covers every member option, so a new option cannot slip in unpinned', () => {
    expect([...MEMBER_OPTIONS].sort()).toEqual(['instructor.check_in_out', 'projects.read']);
  });
});
