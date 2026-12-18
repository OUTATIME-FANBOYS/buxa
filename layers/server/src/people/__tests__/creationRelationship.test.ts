import { describe, expect, it } from 'vitest';
import { createCamp } from '../../shared/__tests__/support';
import { RELATIONSHIP_NEEDED } from '../rules';

const guardianForm = {
  givenName: 'Anna',
  familyName: 'Lee',
  roles: ['guardian' as const],
  dateOfBirth: '1980-04-12',
  phone: '555-0100',
  newHouseholdName: 'Lee family',
};

const camperForm = {
  givenName: 'Ben',
  familyName: 'Lee',
  roles: ['camper' as const],
  dateOfBirth: '2014-03-09',
  phone: '555-0101',
};

describe('creating a person', () => {
  it('stores a parent or guardian in a new household as Guardian, without asking for a relationship', async () => {
    const camp = await createCamp();
    const actor = camp.actor('owner');

    const created = await camp.people.create(actor, guardianForm);
    const [household] = await camp.repos.people.householdsOf(actor.userId, actor.orgId, created.id);

    const member = household.members.find(m => m.personId === created.id);
    expect(member?.relationship).toBe('Guardian');
    expect(member?.isGuardian).toBe(true);
  });

  it('still refuses a camper who joins a household and gives no relationship', async () => {
    const camp = await createCamp();
    const actor = camp.actor('owner');
    const guardian = await camp.people.create(actor, guardianForm);
    const [household] = await camp.repos.people.householdsOf(actor.userId, actor.orgId, guardian.id);

    await expect(camp.people.create(actor, { ...camperForm, householdId: household.id })).rejects.toThrow(
      RELATIONSHIP_NEEDED,
    );
  });

  it('keeps the relationship a camper gives', async () => {
    const camp = await createCamp();
    const actor = camp.actor('owner');
    const guardian = await camp.people.create(actor, guardianForm);
    const [household] = await camp.repos.people.householdsOf(actor.userId, actor.orgId, guardian.id);

    const child = await camp.people.create(actor, {
      ...camperForm,
      householdId: household.id,
      relationship: 'Son',
    });
    const [childHousehold] = await camp.repos.people.householdsOf(actor.userId, actor.orgId, child.id);

    expect(childHousehold.members.find(m => m.personId === child.id)?.relationship).toBe('Son');
  });
});
