import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_SEARCH_RESULTS } from '@buxa/domain';
import { isHouseholdNotFound, isPersonNotFound, type NewPersonRecord } from '../PeopleRepository';
import {
  expectRejection,
  ISO_INSTANT,
  LOCAL_DATE,
  samplePerson,
  type RepositoryFactory,
  type RepositoryFixture,
} from './fixture';

/** One contract for every PeopleRepository adapter: the Postgres one and the in-memory one must pass the same tests. */
export function peopleRepositoryContract(factory: RepositoryFactory): void {
  describe('PeopleRepository contract', () => {
    let fx: RepositoryFixture;
    beforeEach(async () => {
      fx = await factory();
    });
    afterEach(async () => {
      await fx.close();
    });

    describe('create and get', () => {
      it('returns dates as YYYY-MM-DD and instants as ISO strings', async () => {
        const created = await fx.repos.people.create(fx.actor, samplePerson({ dateOfBirth: '2014-03-09' }));
        expect(created.dateOfBirth).toMatch(LOCAL_DATE);
        expect(created.dateOfBirth).toBe('2014-03-09');
        expect(created.createdAt).toMatch(ISO_INSTANT);
        expect(created.archivedAt).toBeNull();
      });

      it('stores the roles sorted and the optional fields', async () => {
        const created = await fx.repos.people.create(
          fx.actor,
          samplePerson({
            roles: ['guardian', 'camper'],
            email: 'ada@example.test',
            phone: '+44 20 0000 0000',
          }),
        );
        expect(created.roles).toEqual(['camper', 'guardian']);
        expect(created).toMatchObject({
          email: 'ada@example.test',
          phone: '+44 20 0000 0000',
          dateOfBirth: '1985-06-15',
        });
      });

      it('reads back exactly what it created', async () => {
        const created = await fx.repos.people.create(fx.actor, samplePerson());
        expect(await fx.repos.people.get(fx.actor.userId, fx.actor.orgId, created.id)).toEqual(created);
      });

      it('returns null for an unknown or malformed id', async () => {
        expect(await fx.repos.people.get(fx.actor.userId, fx.actor.orgId, randomUUID())).toBeNull();
        expect(await fx.repos.people.get(fx.actor.userId, fx.actor.orgId, 'not-a-uuid')).toBeNull();
      });

      it('audits person.create', async () => {
        await fx.repos.people.create(fx.actor, samplePerson());
        expect(await fx.auditActions()).toEqual(['person.create']);
      });
    });

    describe('update and archive', () => {
      it('changes only the fields given and replaces roles when given', async () => {
        const created = await fx.repos.people.create(fx.actor, samplePerson({ roles: ['camper'] }));
        const updated = await fx.repos.people.update(fx.actor, created.id, {
          givenName: 'Augusta',
          roles: ['camper', 'participant'],
        });
        expect(updated).toMatchObject({
          givenName: 'Augusta',
          familyName: 'Lovelace',
          roles: ['camper', 'participant'],
        });
        expect(updated.createdAt).toBe(created.createdAt);
      });

      it('can clear an optional field', async () => {
        // Phone and date of birth are required, so the optional field here is the email.
        const created = await fx.repos.people.create(fx.actor, samplePerson({ email: 'ada@example.test' }));
        const updated = await fx.repos.people.update(fx.actor, created.id, { email: null });
        expect(updated.email).toBeNull();
      });

      it('throws PersonNotFoundError for an unknown id', async () => {
        await expectRejection(fx.repos.people.update(fx.actor, randomUUID(), { givenName: 'X' }), isPersonNotFound);
      });

      it('archive sets archivedAt once and keeps the first time', async () => {
        const created = await fx.repos.people.create(fx.actor, samplePerson());
        const first = await fx.repos.people.archive(fx.actor, created.id, '2027-06-01T10:00:00.000Z');
        const second = await fx.repos.people.archive(fx.actor, created.id, '2027-07-01T10:00:00.000Z');
        expect(first.archivedAt).toBe('2027-06-01T10:00:00.000Z');
        expect(second.archivedAt).toBe(first.archivedAt);
      });

      it('audits update with the field names only, and archive', async () => {
        const created = await fx.repos.people.create(fx.actor, samplePerson());
        await fx.repos.people.update(fx.actor, created.id, { email: 'ada@example.test' });
        await fx.repos.people.archive(fx.actor, created.id, '2027-06-01T10:00:00.000Z');
        expect(await fx.auditActions()).toEqual(['person.create', 'person.update', 'person.archive']);
      });
    });

    describe('lists and search', () => {
      it('list orders by given name, then family name', async () => {
        await fx.repos.people.create(fx.actor, samplePerson({ givenName: 'Zed', familyName: 'Adams' }));
        await fx.repos.people.create(fx.actor, samplePerson({ givenName: 'Amy', familyName: 'Baker' }));
        await fx.repos.people.create(fx.actor, samplePerson({ givenName: 'Ben', familyName: 'Adams' }));
        const names = (await fx.repos.people.list(fx.actor.userId, fx.actor.orgId, {})).map(
          p => `${p.givenName} ${p.familyName}`,
        );
        expect(names).toEqual(['Amy Baker', 'Ben Adams', 'Zed Adams']);
      });

      it('list filters by role and hides archived people unless asked', async () => {
        const camper = await fx.repos.people.create(
          fx.actor,
          samplePerson({ roles: ['camper'], familyName: 'Camper' }),
        );
        await fx.repos.people.create(fx.actor, samplePerson({ roles: ['instructor'], familyName: 'Teacher' }));
        await fx.repos.people.archive(fx.actor, camper.id, '2027-06-01T10:00:00.000Z');
        expect(await fx.repos.people.list(fx.actor.userId, fx.actor.orgId, { role: 'camper' })).toHaveLength(0);
        expect(
          await fx.repos.people.list(fx.actor.userId, fx.actor.orgId, { role: 'camper', includeArchived: true }),
        ).toHaveLength(1);
        expect((await fx.repos.people.list(fx.actor.userId, fx.actor.orgId, {})).map(p => p.familyName)).toEqual([
          'Teacher',
        ]);
        expect(await fx.repos.people.list(fx.actor.userId, fx.actor.orgId, { includeArchived: true })).toHaveLength(2);
      });

      it('the page count respects the role filter and the search, and pages follow the list order', async () => {
        const { orgId, userId } = fx.actor;
        for (const familyName of ['Adams', 'Baker', 'Clark']) {
          await fx.repos.people.create(fx.actor, samplePerson({ givenName: 'Kim', familyName, roles: ['camper'] }));
        }
        await fx.repos.people.create(
          fx.actor,
          samplePerson({ givenName: 'Kim', familyName: 'Dune', roles: ['guardian'] }),
        );
        await fx.repos.people.create(
          fx.actor,
          samplePerson({ givenName: 'Lee', familyName: 'Ford', roles: ['camper'] }),
        );

        const campers = { term: '', role: 'camper' as const };
        expect(await fx.repos.people.countPeople(userId, orgId, campers)).toBe(4);
        expect(await fx.repos.people.countPeople(userId, orgId, { term: '' })).toBe(5);
        expect(await fx.repos.people.countPeople(userId, orgId, { term: 'kim', role: 'camper' })).toBe(3);

        const second = await fx.repos.people.listPeoplePage(userId, orgId, campers, { offset: 2, limit: 2 });
        expect(second.map(p => p.familyName)).toEqual(['Clark', 'Ford']);
        expect(
          await fx.repos.people.listPeoplePage(
            userId,
            orgId,
            { term: 'kim', role: 'camper' },
            { offset: 0, limit: 25 },
          ),
        ).toHaveLength(3);
        expect(await fx.repos.people.listPeoplePage(userId, orgId, campers, { offset: 4, limit: 25 })).toEqual([]);
      });

      it('getMany returns the requested people, in list order', async () => {
        const a = await fx.repos.people.create(fx.actor, samplePerson({ familyName: 'Adams' }));
        const b = await fx.repos.people.create(fx.actor, samplePerson({ familyName: 'Baker' }));
        await fx.repos.people.create(fx.actor, samplePerson({ familyName: 'Cole' }));
        const found = await fx.repos.people.getMany(fx.actor.userId, fx.actor.orgId, [
          b.id,
          a.id,
          randomUUID(),
          'nope',
        ]);
        expect(found.map(p => p.id)).toEqual([a.id, b.id]);
        expect(await fx.repos.people.getMany(fx.actor.userId, fx.actor.orgId, [])).toEqual([]);
      });

      it('search is case- and accent-insensitive across given and family names', async () => {
        await fx.repos.people.create(fx.actor, samplePerson({ givenName: 'José', familyName: 'García' }));
        await fx.repos.people.create(fx.actor, samplePerson({ givenName: 'Ann', familyName: 'Smith' }));
        const names = async (q: string) =>
          (await fx.repos.people.search(fx.actor.userId, fx.actor.orgId, q, 20)).map(p => p.givenName);
        expect(await names('jose')).toEqual(['José']);
        expect(await names('GARCIA')).toEqual(['José']);
        expect(await names('  josé   garcía ')).toEqual(['José']);
        expect(await names('ann smith')).toEqual(['Ann']);
        expect(await names('ann garcia')).toEqual([]);
        expect(await names('   ')).toEqual([]);
      });

      it('search hides archived people and respects the limit, capped at MAX_SEARCH_RESULTS', async () => {
        const archived = await fx.repos.people.create(fx.actor, samplePerson({ familyName: 'Hidden' }));
        await fx.repos.people.archive(fx.actor, archived.id, '2027-06-01T10:00:00.000Z');
        for (let i = 0; i < MAX_SEARCH_RESULTS + 3; i += 1) {
          await fx.repos.people.create(fx.actor, samplePerson({ givenName: `Kim${i}`, familyName: 'Kim' }));
        }
        expect(await fx.repos.people.search(fx.actor.userId, fx.actor.orgId, 'hidden', 50)).toEqual([]);
        expect(await fx.repos.people.search(fx.actor.userId, fx.actor.orgId, 'kim', 5)).toHaveLength(5);
        expect(await fx.repos.people.search(fx.actor.userId, fx.actor.orgId, 'kim', 1000)).toHaveLength(
          MAX_SEARCH_RESULTS,
        );
        expect(await fx.repos.people.search(fx.actor.userId, fx.actor.orgId, 'kim', 0)).toEqual([]);
      });
    });

    describe('households', () => {
      it('creates a household, links members and reads them back', async () => {
        const parent = await fx.repos.people.create(
          fx.actor,
          samplePerson({ roles: ['guardian'], familyName: 'Parent' }),
        );
        const child = await fx.repos.people.create(fx.actor, samplePerson({ roles: ['camper'], familyName: 'Child' }));
        const household = await fx.repos.people.createHousehold(fx.actor, 'The Lovelaces');
        expect(household.members).toEqual([]);
        await fx.repos.people.link(fx.actor, {
          householdId: household.id,
          personId: parent.id,
          relationship: 'mother',
          isGuardian: true,
          canPickup: true,
        });
        const linked = await fx.repos.people.link(fx.actor, {
          householdId: household.id,
          personId: child.id,
          relationship: 'daughter',
          isGuardian: false,
          canPickup: false,
        });
        expect(linked.members.map(m => m.personId).sort()).toEqual([parent.id, child.id].sort());
        expect(linked.members.find(m => m.personId === parent.id)).toMatchObject({ isGuardian: true, canPickup: true });
        expect(await fx.repos.people.getHousehold(fx.actor.userId, fx.actor.orgId, household.id)).toEqual(linked);
        expect((await fx.repos.people.householdsOf(fx.actor.userId, fx.actor.orgId, child.id)).map(h => h.id)).toEqual([
          household.id,
        ]);
      });

      it('create can join a new household in the same step, with the link flags', async () => {
        const parent = await fx.repos.people.create(
          fx.actor,
          samplePerson({ roles: ['guardian'], familyName: 'Parent' }),
          {
            newHouseholdName: 'The Parents',
            relationship: 'mother',
            isGuardian: true,
            canPickup: false,
          },
        );
        const households = await fx.repos.people.listHouseholds(fx.actor.userId, fx.actor.orgId);
        expect(households).toHaveLength(1);
        expect(households[0]).toMatchObject({
          name: 'The Parents',
          members: [{ personId: parent.id, relationship: 'mother', isGuardian: true, canPickup: false }],
        });
      });

      it('create can join an existing household', async () => {
        const household = await fx.repos.people.createHousehold(fx.actor, 'The Lovelaces');
        const child = await fx.repos.people.create(fx.actor, samplePerson({ roles: ['camper'] }), {
          householdId: household.id,
          relationship: 'daughter',
          isGuardian: false,
          canPickup: false,
        });
        expect(
          (await fx.repos.people.getHousehold(fx.actor.userId, fx.actor.orgId, household.id))?.members.map(
            m => m.personId,
          ),
        ).toEqual([child.id]);
      });

      it('listHouseholds orders by name and includes the members', async () => {
        await fx.repos.people.createHousehold(fx.actor, 'Zeta');
        await fx.repos.people.createHousehold(fx.actor, 'Alpha');
        expect((await fx.repos.people.listHouseholds(fx.actor.userId, fx.actor.orgId)).map(h => h.name)).toEqual([
          'Alpha',
          'Zeta',
        ]);
        expect(await fx.repos.people.listHouseholds(fx.actor.userId, fx.actor.orgId)).toHaveLength(2);
        expect(await fx.repos.people.listHouseholds(fx.otherActor.userId, fx.otherActor.orgId)).toEqual([]);
      });

      it('listHouseholds and householdsOf give each household only its own members, in one read', async () => {
        const a = await fx.repos.people.create(fx.actor, samplePerson({ roles: ['guardian'] }));
        const b = await fx.repos.people.create(fx.actor, samplePerson({ roles: ['camper'] }));
        const c = await fx.repos.people.create(fx.actor, samplePerson({ roles: ['camper'] }));
        const first = await fx.repos.people.createHousehold(fx.actor, 'First');
        const second = await fx.repos.people.createHousehold(fx.actor, 'Second');
        await fx.repos.people.createHousehold(fx.actor, 'Empty');
        const link = (householdId: string, personId: string) =>
          fx.repos.people.link(fx.actor, {
            householdId,
            personId,
            relationship: 'other',
            isGuardian: false,
            canPickup: false,
          });
        await link(first.id, a.id);
        await link(first.id, b.id);
        await link(second.id, b.id);
        await link(second.id, c.id);

        const listed = await fx.repos.people.listHouseholds(fx.actor.userId, fx.actor.orgId);
        const memberIds = (name: string) =>
          listed
            .find(h => h.name === name)
            ?.members.map(m => m.personId)
            .sort();
        expect(listed.map(h => h.name)).toEqual(['Empty', 'First', 'Second']);
        expect(memberIds('Empty')).toEqual([]);
        expect(memberIds('First')).toEqual([a.id, b.id].sort());
        expect(memberIds('Second')).toEqual([b.id, c.id].sort());

        const ofB = await fx.repos.people.householdsOf(fx.actor.userId, fx.actor.orgId, b.id);
        expect(ofB.map(h => h.name).sort()).toEqual(['First', 'Second']);
        expect(
          ofB
            .find(h => h.name === 'Second')
            ?.members.map(m => m.personId)
            .sort(),
        ).toEqual([b.id, c.id].sort());
      });

      it('link replaces the existing link for the same person', async () => {
        const person = await fx.repos.people.create(fx.actor, samplePerson());
        const household = await fx.repos.people.createHousehold(fx.actor, 'Home');
        await fx.repos.people.link(fx.actor, {
          householdId: household.id,
          personId: person.id,
          relationship: 'son',
          isGuardian: false,
          canPickup: false,
        });
        const relinked = await fx.repos.people.link(fx.actor, {
          householdId: household.id,
          personId: person.id,
          relationship: 'guardian',
          isGuardian: true,
          canPickup: true,
        });
        expect(relinked.members).toEqual([
          { personId: person.id, relationship: 'guardian', isGuardian: true, canPickup: true },
        ]);
      });

      it('unlink removes the link and returns the household', async () => {
        const person = await fx.repos.people.create(fx.actor, samplePerson());
        const household = await fx.repos.people.createHousehold(fx.actor, 'Home');
        await fx.repos.people.link(fx.actor, {
          householdId: household.id,
          personId: person.id,
          relationship: 'son',
          isGuardian: false,
          canPickup: false,
        });
        const after = await fx.repos.people.unlink(fx.actor, household.id, person.id);
        expect(after.members).toEqual([]);
        expect(await fx.repos.people.householdsOf(fx.actor.userId, fx.actor.orgId, person.id)).toEqual([]);
      });

      it('throws the household and person errors for unknown ids', async () => {
        const person = await fx.repos.people.create(fx.actor, samplePerson());
        const household = await fx.repos.people.createHousehold(fx.actor, 'Home');
        await expectRejection(
          fx.repos.people.link(fx.actor, {
            householdId: household.id,
            personId: randomUUID(),
            relationship: 'x',
            isGuardian: false,
            canPickup: false,
          }),
          isPersonNotFound,
        );
        await expectRejection(
          fx.repos.people.link(fx.actor, {
            householdId: randomUUID(),
            personId: person.id,
            relationship: 'x',
            isGuardian: false,
            canPickup: false,
          }),
          isHouseholdNotFound,
        );
        await expectRejection(fx.repos.people.unlink(fx.actor, randomUUID(), person.id), isHouseholdNotFound);
      });
    });

    describe('organisation isolation', () => {
      it('another organisation cannot read people, households or search results', async () => {
        const person = await fx.repos.people.create(fx.actor, samplePerson());
        const household = await fx.repos.people.createHousehold(fx.actor, 'Home');
        await fx.repos.people.link(fx.actor, {
          householdId: household.id,
          personId: person.id,
          relationship: 'son',
          isGuardian: false,
          canPickup: false,
        });
        const other = fx.otherActor.orgId;
        expect(await fx.repos.people.get(fx.otherActor.userId, other, person.id)).toBeNull();
        expect(await fx.repos.people.getMany(fx.otherActor.userId, other, [person.id])).toEqual([]);
        expect(await fx.repos.people.list(fx.otherActor.userId, other, { includeArchived: true })).toEqual([]);
        expect(await fx.repos.people.search(fx.otherActor.userId, other, 'ada', 20)).toEqual([]);
        expect(await fx.repos.people.getHousehold(fx.otherActor.userId, other, household.id)).toBeNull();
        expect(await fx.repos.people.householdsOf(fx.otherActor.userId, other, person.id)).toEqual([]);
      });

      it('another organisation cannot change people or households, nor link across organisations', async () => {
        const person = await fx.repos.people.create(fx.actor, samplePerson());
        const household = await fx.repos.people.createHousehold(fx.actor, 'Home');
        await expectRejection(fx.repos.people.update(fx.otherActor, person.id, { givenName: 'X' }), isPersonNotFound);
        await expectRejection(
          fx.repos.people.archive(fx.otherActor, person.id, '2027-06-01T10:00:00.000Z'),
          isPersonNotFound,
        );
        await expectRejection(
          fx.repos.people.link(fx.otherActor, {
            householdId: household.id,
            personId: person.id,
            relationship: 'x',
            isGuardian: false,
            canPickup: false,
          }),
          isPersonNotFound,
        );
        await expectRejection(fx.repos.people.unlink(fx.otherActor, household.id, person.id), isHouseholdNotFound);
        expect((await fx.repos.people.get(fx.actor.userId, fx.actor.orgId, person.id))?.givenName).toBe('Ada');
      });
    });

    describe('headcount', () => {
      const TODAY = '2027-07-01';
      const count = () => fx.repos.people.headcount(fx.actor.userId, fx.actor.orgId, TODAY, ['instructor']);
      const person = async (roles: NewPersonRecord['roles'] = ['participant']) =>
        (await fx.repos.people.create(fx.actor, samplePerson({ roles }))).id;
      const member = (personId: string, startsOn: string, endsOn: string) =>
        fx.repos.memberships.add(fx.actor, { personId, plan: 'Season', startsOn, endsOn });

      it('counts each person once, by the status personAccess would give', async () => {
        const current = await person(['instructor']);
        await member(current, '2027-06-01', '2027-08-01');
        await member(current, '2026-06-01', '2026-08-01');
        const coming = await person();
        await member(coming, '2027-08-01', '2027-09-01');
        await member(coming, '2026-06-01', '2026-08-01');
        const ended = await person();
        await member(ended, '2026-06-01', '2026-08-01');
        const revoked = await person();
        const cancelled = await member(revoked, '2027-06-01', '2027-08-01');
        await fx.repos.memberships.revoke(fx.actor, cancelled.id, 'left', '2027-06-02T00:00:00.000Z');
        await person();
        const archived = await person(['instructor']);
        await fx.repos.people.archive(fx.actor, archived, '2027-06-01T10:00:00.000Z');

        expect(await count()).toEqual({
          people: 5,
          staff: 1,
          membership: { valid: 1, notStarted: 1, expired: 1, none: 2 },
        });
      });

      it("is all zeros for an empty camp, and never counts another organisation's people", async () => {
        await fx.repos.people.create(fx.otherActor, samplePerson());

        expect(await count()).toEqual({
          people: 0,
          staff: 0,
          membership: { valid: 0, notStarted: 0, expired: 0, none: 0 },
        });
      });
    });
  });
}
