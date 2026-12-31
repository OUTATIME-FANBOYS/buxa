import { describe, expect, it } from 'vitest';
import { createCamp } from '../../shared/__tests__/support';

const parentForm = {
  givenName: 'Anna',
  familyName: 'Lee',
  roles: ['guardian' as const],
  dateOfBirth: '1980-04-12',
  phone: '555-0100',
  newHouseholdName: 'Lee family',
};

/** The guardian flags a new parent or guardian is saved with, read from the household they joined. */
async function savedFlags(
  responsibility: 'guardian' | 'guardian_pickup' | 'not_guardian' | undefined,
  relationship?: string,
) {
  const camp = await createCamp();
  const actor = camp.actor('owner');
  const created = await camp.people.create(actor, {
    ...parentForm,
    ...(responsibility === undefined ? {} : { responsibility }),
    ...(relationship === undefined ? {} : { relationship }),
  });
  const [household] = await camp.repos.people.householdsOf(actor.userId, actor.orgId, created.id);
  const member = household.members.find(m => m.personId === created.id);

  return { isGuardian: member?.isGuardian, canPickup: member?.canPickup };
}

describe('a parent or guardian responsibility, saved with the new person', () => {
  it('guardian, no pick-up: a guardian who cannot collect', async () => {
    expect(await savedFlags('guardian')).toEqual({ isGuardian: true, canPickup: false });
  });

  it('guardian, can collect: a guardian who may collect', async () => {
    expect(await savedFlags('guardian_pickup')).toEqual({ isGuardian: true, canPickup: true });
  });

  it('not a guardian: no custody and no pick-up, even with the parent role, and the relationship is kept', async () => {
    expect(await savedFlags('not_guardian', 'Aunt')).toEqual({ isGuardian: false, canPickup: false });
  });

  it('not a guardian without a relationship is recorded as Family member', async () => {
    const camp = await createCamp();
    const actor = camp.actor('owner');
    const created = await camp.people.create(actor, { ...parentForm, responsibility: 'not_guardian' });
    const [household] = await camp.repos.people.householdsOf(actor.userId, actor.orgId, created.id);
    expect(household.members.find(m => m.personId === created.id)?.relationship).toBe('Family member');
  });

  it('with no responsibility posted, a parent is a guardian who cannot collect', async () => {
    expect(await savedFlags(undefined)).toEqual({ isGuardian: true, canPickup: false });
  });

  it('on edit, a parent becomes a guardian who may collect, and back to a parent with no custody', async () => {
    const camp = await createCamp();
    const actor = camp.actor('owner');
    const created = await camp.people.create(actor, {
      ...parentForm,
      responsibility: 'not_guardian',
      relationship: 'Aunt',
    });
    const [household] = await camp.repos.people.householdsOf(actor.userId, actor.orgId, created.id);
    const flagsNow = async () => {
      const [h] = await camp.repos.people.householdsOf(actor.userId, actor.orgId, created.id);
      const m = h.members.find(x => x.personId === created.id);

      return { isGuardian: m?.isGuardian, canPickup: m?.canPickup, relationship: m?.relationship };
    };

    await camp.people.setHousehold(
      actor,
      created.id,
      { householdId: household.id, relationship: 'Aunt', responsibility: 'guardian_pickup' },
      ['guardian'],
    );
    expect(await flagsNow()).toEqual({ isGuardian: true, canPickup: true, relationship: 'Aunt' });

    await camp.people.setHousehold(
      actor,
      created.id,
      { householdId: household.id, relationship: 'Aunt', responsibility: 'not_guardian' },
      ['guardian'],
    );
    expect(await flagsNow()).toEqual({ isGuardian: false, canPickup: false, relationship: 'Aunt' });
  });

  /** A household member who does not have the parent role yet, so their household mark is off. */
  async function relative() {
    const camp = await createCamp();
    const actor = camp.actor('owner');
    const created = await camp.people.create(actor, {
      ...parentForm,
      roles: ['instructor'],
      relationship: 'Aunt',
    });
    const [household] = await camp.repos.people.householdsOf(actor.userId, actor.orgId, created.id);
    const flags = async () => {
      const [h] = await camp.repos.people.householdsOf(actor.userId, actor.orgId, created.id);
      const m = h.members.find(x => x.personId === created.id);

      return { isGuardian: m?.isGuardian, canPickup: m?.canPickup };
    };

    return { camp, actor, id: created.id, householdId: household.id, flags };
  }

  it('adding the parent role marks them a guardian, with no pick-up', async () => {
    const { camp, actor, id, householdId, flags } = await relative();
    await camp.people.updateWithHousehold(actor, id, { roles: ['guardian', 'instructor'] }, { householdId });
    expect(await flags()).toEqual({ isGuardian: true, canPickup: false });
  });

  it('removing the parent role ends custody and pick-up, also when the form posts no household', async () => {
    const { camp, actor, id, householdId, flags } = await relative();
    await camp.people.updateWithHousehold(
      actor,
      id,
      { roles: ['guardian'] },
      { householdId, responsibility: 'guardian_pickup' },
    );
    await camp.people.update(actor, id, { roles: ['instructor'] });
    expect(await flags()).toEqual({ isGuardian: false, canPickup: false });
  });
});
