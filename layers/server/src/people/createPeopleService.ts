import type { CardFamily } from '@buxa/shared';
import { STAFF_ROLES } from '@buxa/domain';
import type { CampHeadcount } from './PeopleService';
import { PersonPhoneSchema, RequiredDateOfBirthSchema } from '@buxa/contracts';
import type {
  EmergencyContact,
  EmergencyContactInput,
  GuardianResponsibility,
  HouseholdLinkInput,
  NewPersonInput,
  Person,
  PersonListQuery,
  PersonPage,
  PersonPatchInput,
  PersonSummary,
} from '@buxa/contracts';
import {
  can,
  isMinor,
  isInstructorView,
  MAX_SEARCH_RESULTS,
  pageSpan,
  type Actor,
  type CampRole,
  type LocalDate,
} from '@buxa/domain';
import { assertAllowed } from '../shared/auth/authorize';
import { assignedTo, instructorScopeOf } from '../classes/instructorScope';
import { badRequest, conflict, forbidden, notFound } from '../shared/http/errors';
import type { MembershipRecord } from '../memberships/MembershipRepository';
import type {
  EmergencyContactRecord,
  HouseholdRecord,
  PersonHouseholdLink,
  PersonPatchRecord,
  PersonRecord,
} from './PeopleRepository';
import { campToday } from '../shared/campDay';
import { guard } from '../shared/errors';
import { campZone, toHouseholds, toPersonMembership, toSummary, onSiteByPerson } from '../shared/views';
import { guardedChildIds } from '../credentials/badgeAccess';
import type { PeopleService, PeopleServiceDeps } from './PeopleService';
import { personPageFilter } from './personPageFilter';
import {
  CAMPER_NEEDS_GUARDIAN,
  CHOOSE_ROLE,
  isGuardianRole,
  PICKUP_NEEDS_GUARDIAN,
  RELATIONSHIP_NEEDED,
} from './rules';

/* What creates or widens a guardian's view needs people:widen_family_access (admin and owner). The database holds the same rules. */
const ADD_GUARDIAN_REFUSED = 'Only an admin or the owner can add a parent or guardian.';
const ADD_CHILD_REFUSED = 'Only an admin or the owner can add a child to this household.';
const CHANGE_EMAIL_REFUSED = 'Only an admin or the owner can change the email of a child or a guardian.';

/** The first message of a failed parse, or the fallback when there is none to name. */
const firstMessage = (error: { issues: readonly { message: string }[] }, fallback: string): string =>
  error.issues[0]?.message ?? fallback;

/**
 * Every person is saved with a date of birth and a phone number, whatever their role (the rules of NewPersonInputSchema, which the
 * Add and Edit forms and the registration use too). The service checks them itself, so a caller that skips the form cannot save a
 * person without them.
 */
function assertBirthAndPhone(dateOfBirth: string | undefined, phone: string | undefined): void {
  if (dateOfBirth !== undefined) {
    const birth = RequiredDateOfBirthSchema.safeParse(dateOfBirth);
    if (!birth.success) {
      throw badRequest(firstMessage(birth.error, 'Enter the date of birth.'));
    }
  }
  if (phone !== undefined) {
    const tel = PersonPhoneSchema.safeParse(phone);
    if (!tel.success) {
      throw badRequest(firstMessage(tel.error, 'Enter a phone number.'));
    }
  }
}

/** Blank text means "no value" for the optional contact fields. */
const blankToNull = (value: string | null): string | null => (value === null || value.trim() === '' ? null : value);

/** An email is stored in lower case, so one address is one value (the database makes it unique in a camp). */
const emailOrNull = (value: string | null): string | null => {
  const email = blankToNull(value);

  return email === null ? null : email.trim().toLowerCase();
};

function toPatchRecord(patch: PersonPatchInput): PersonPatchRecord {
  const out: PersonPatchRecord = {};
  if (patch.givenName !== undefined) {
    out.givenName = patch.givenName;
  }
  if (patch.familyName !== undefined) {
    out.familyName = patch.familyName;
  }
  if (patch.dateOfBirth !== undefined) {
    out.dateOfBirth = patch.dateOfBirth;
  }
  if (patch.email !== undefined) {
    out.email = emailOrNull(patch.email);
  }
  if (patch.phone !== undefined) {
    out.phone = blankToNull(patch.phone);
  }
  if (patch.roles !== undefined) {
    out.roles = patch.roles;
  }

  return out;
}

/** The stored contact for a posted one. A blank name means none (the input schema keeps name and phone blank together). */
const contactRecordOf = (input: EmergencyContactInput | undefined): EmergencyContactRecord | null =>
  input === undefined || input.name === ''
    ? null
    : { name: input.name, phone: input.phone, relationship: blankToNull(input.relationship) };

/** What a viewer is shown for the contact: blanks where none is recorded. The caller decides whether to show it at all. */
const emergencyView = (contact: EmergencyContactRecord | null): EmergencyContact => ({
  name: contact?.name ?? null,
  phone: contact?.phone ?? null,
  relationship: contact?.relationship ?? null,
});

const requireRelationship = (relationship: string | undefined): string => {
  if (relationship === undefined || relationship.trim() === '') {
    throw badRequest(RELATIONSHIP_NEEDED);
  }

  return relationship;
};

/** What a guardian is recorded as when they join a household and give no relationship. */
const GUARDIAN_RELATIONSHIP = 'Guardian';

/**
 * The guardian and pick-up flags a responsibility means for a person with these roles. Only the guardian role can be a guardian,
 * and pick-up is only ever with a guardian, so the three responsibilities are the whole set of outcomes.
 */
const flagsFor = (
  roles: readonly CampRole[],
  responsibility: GuardianResponsibility,
): { isGuardian: boolean; canPickup: boolean } => {
  const isGuardian = isGuardianRole(roles) && responsibility !== 'not_guardian';

  return { isGuardian, canPickup: isGuardian && responsibility === 'guardian_pickup' };
};

/** What a parent who is not a guardian is recorded as when no relationship is typed. */
const GENERIC_FAMILY_RELATIONSHIP = 'Family member';

/**
 * The relationship stored when a person joins a household on creation. A blank one is defaulted for a parent or guardian: "Guardian"
 * for a guardian, "Family member" for a parent who is not one. Anyone else (a camper) must say how they are related.
 */
const creationRelationshipOf = (relationship: string | undefined, isGuardian: boolean, parentRole: boolean): string => {
  if (relationship === undefined || relationship.trim() === '') {
    if (isGuardian) {
      return GUARDIAN_RELATIONSHIP;
    }
    if (parentRole) {
      return GENERIC_FAMILY_RELATIONSHIP;
    }
  }

  return requireRelationship(relationship);
};

/**
 * Whether the actor sees custody information: memberships, guardian and pick-up flags, badge status. Staff and above only, the
 * same line as people:read_contact. Viewers get names and roles.
 */
const seesCustody = (actor: Actor): boolean => can(actor, 'people:read_contact');

/** Groups memberships by person. */
function byPerson(records: readonly MembershipRecord[]): Map<string, MembershipRecord[]> {
  const groups = new Map<string, MembershipRecord[]>();
  for (const record of records) {
    groups.set(record.personId, [...(groups.get(record.personId) ?? []), record]);
  }

  return groups;
}

export function createPeopleService(deps: PeopleServiceDeps): PeopleService {
  const { people, memberships, credentials, attendance, classes, orgs, clock } = deps;

  const todayFor = async (actor: Pick<Actor, 'userId' | 'orgId'>): Promise<LocalDate> =>
    campToday(clock, await campZone(orgs, actor));

  /** Puts a person back in the household they were in before an edit (or out of any, when there was none). Used only to undo. */
  async function restoreHousehold(actor: Actor, personId: string, before: HouseholdRecord | undefined): Promise<void> {
    const now = (await people.householdsOf(actor.userId, actor.orgId, personId))[0];
    if (now && now.id !== before?.id) {
      await people.unlink(actor, now.id, personId);
    }
    const member = before?.members.find(m => m.personId === personId);
    if (before && member) {
      await people.link(actor, {
        householdId: before.id,
        personId,
        relationship: member.relationship,
        isGuardian: member.isGuardian,
        canPickup: member.canPickup,
      });
    }
  }

  /** The list rows for these people: memberships, on-site state and access status, as far as the actor may see them. */
  async function summarise(actor: Actor, records: readonly PersonRecord[]): Promise<PersonSummary[]> {
    const [ms, onSite, today] = await Promise.all([
      memberships.forPeople(
        actor.userId,
        actor.orgId,
        records.map(p => p.id),
      ),
      onSiteByPerson(
        attendance,
        actor,
        records.map(p => p.id),
      ),
      todayFor(actor),
    ]);
    const groups = byPerson(ms);
    const custody = seesCustody(actor);

    return records.map(p => toSummary(p, groups.get(p.id) ?? [], onSite.has(p.id), today, custody));
  }

  /**
   * The full record as this actor may see it. Contact details and the minor flag are withheld from anyone without people:read_contact.
   * Memberships, pick-up flags and badge status are withheld from the same roles (see seesCustody).
   */
  /**
   * Whether the signed-in user is a guardian of a household this person is a child in. Only the family's own guardian counts,
   * found by the user's explicit links, never by an email address.
   */
  async function isGuardianOf(actor: Pick<Actor, 'userId' | 'orgId'>, personId: string): Promise<boolean> {
    const selves = await people.linkedTo(actor.userId, actor.orgId);

    return (await guardedChildIds(people, actor, selves, await todayFor(actor))).includes(personId);
  }

  /** A child for protection: under 18, or a date of birth that is not known. */
  const protectedChild = async (actor: Actor, dateOfBirth: LocalDate | null): Promise<boolean> =>
    dateOfBirth === null || isMinor({ dateOfBirth, roles: [] }, await todayFor(actor));

  /** Whether a guardian of the household, other than this person, can see its children: by a login, or an email on file. */
  async function hasLinkedGuardian(actor: Actor, household: HouseholdRecord, except?: string): Promise<boolean> {
    for (const member of household.members) {
      if (!member.isGuardian || member.personId === except) {
        continue;
      }
      const guardian = await people.get(actor.userId, actor.orgId, member.personId);
      if (
        guardian &&
        guardian.archivedAt === null &&
        (guardian.email !== null || (await people.hasLogin(actor.userId, actor.orgId, guardian.id)))
      ) {
        return true;
      }
    }

    return false;
  }

  /** Refuses (403) a household link that would create or widen a guardian's view, unless the actor may widen it. */
  async function assertMayJoin(
    actor: Actor,
    household: HouseholdRecord | undefined,
    person: { id?: string; dateOfBirth: LocalDate | null },
    isGuardian: boolean,
  ): Promise<void> {
    if (can(actor, 'people:widen_family_access')) {
      return;
    }
    const member = household?.members.find(m => m.personId === person.id);
    if (isGuardian) {
      if (!member?.isGuardian) {
        throw forbidden(ADD_GUARDIAN_REFUSED);
      }
    } else if (
      household &&
      (!member || member.isGuardian) &&
      (await protectedChild(actor, person.dateOfBirth)) &&
      (await hasLinkedGuardian(actor, household, person.id))
    ) {
      throw forbidden(ADD_CHILD_REFUSED);
    }
  }

  /** Refuses (403) a new email on a child's or a guardian's record, unless the actor may widen family access. */
  async function assertMayChangeEmail(
    actor: Actor,
    person: PersonRecord,
    email: string | null | undefined,
  ): Promise<void> {
    if (
      email === undefined ||
      emailOrNull(email) === (person.email?.toLowerCase() ?? null) ||
      can(actor, 'people:widen_family_access')
    ) {
      return;
    }
    const households = await people.householdsOf(actor.userId, actor.orgId, person.id);
    if (
      person.roles.includes('camper') ||
      (await protectedChild(actor, person.dateOfBirth)) ||
      households.some(h => h.members.some(m => m.personId === person.id && m.isGuardian))
    ) {
      throw forbidden(CHANGE_EMAIL_REFUSED);
    }
  }

  async function personView(actor: Actor, record: PersonRecord, today: LocalDate): Promise<Person> {
    const orgId = actor.orgId;
    const [ms, households, open, badge, guardian] = await Promise.all([
      memberships.forPerson(actor.userId, orgId, record.id),
      people.householdsOf(actor.userId, orgId, record.id),
      attendance.openFor(actor.userId, orgId, record.id),
      credentials.activeFor(actor.userId, orgId, record.id),
      isGuardianOf(actor, record.id),
    ]);
    const seeContact = can(actor, 'people:read_contact');
    const custody = seesCustody(actor);
    // The emergency contact: staff see it, and so does the family's guardian. Editing is staff (people:update) or that guardian, with
    // read access to the camp, and never in an archived camp.
    const seeEmergency = seeContact || guardian;
    const editEmergency = !actor.archived && (can(actor, 'people:update') || (guardian && can(actor, 'people:read')));

    return {
      ...toSummary(record, ms, open !== null, today, custody),
      dateOfBirth: seeContact ? record.dateOfBirth : null,
      email: seeContact ? record.email : null,
      phone: seeContact ? record.phone : null,
      isMinor: seeContact ? isMinor(record, today) : null,
      memberships: custody ? ms.map(m => toPersonMembership(m, today)) : null,
      // A teacher sees no households: their members are guardians and other families, by name.
      households: isInstructorView(actor) ? [] : await toHouseholds(people, actor, households, custody),
      hasActiveBadge: custody ? badge !== null : null,
      emergencyContact: seeEmergency ? emergencyView(record.emergencyContact) : null,
      canEditEmergencyContact: editEmergency,
    };
  }

  /** Whether the person is in some household that has a guardian other than themselves. */
  /** Only admins and owners change the roles of someone who can sign in (#604); anyone who may edit can save them unchanged. */
  async function assertMayChangeRoles(
    actor: Actor,
    person: PersonRecord,
    roles: readonly CampRole[] | undefined,
  ): Promise<void> {
    const unchanged =
      roles === undefined ||
      (roles.every(role => person.roles.includes(role)) && person.roles.every(role => roles.includes(role)));
    if (unchanged || can(actor, 'people:change_login_roles')) {
      return;
    }
    if (await people.hasLogin(actor.userId, actor.orgId, person.id)) {
      throw forbidden('Only an admin or the owner can change the roles of a person who can sign in.');
    }
  }

  async function hasGuardianHousehold(actor: Pick<Actor, 'userId' | 'orgId'>, personId: string): Promise<boolean> {
    const households = await people.householdsOf(actor.userId, actor.orgId, personId);

    return households.some(h => h.members.some(m => m.personId !== personId && m.isGuardian));
  }

  /**
   * The household link for a new person, or undefined when they join none. A camper must join a household that already has a
   * guardian; a new household starts with none, so it can only take a non-camper. Checked before anything is written.
   */
  async function householdLinkFor(actor: Actor, input: NewPersonInput): Promise<PersonHouseholdLink | undefined> {
    const camper = input.roles.includes('camper');
    // The guardian flag needs the guardian role and a responsibility that is not "not a guardian"; pick-up needs a guardian.
    const { isGuardian, canPickup } = flagsFor(input.roles, input.responsibility ?? 'guardian');
    if (input.householdId !== undefined) {
      const household = await people.getHousehold(actor.userId, actor.orgId, input.householdId);
      if (!household) {
        throw badRequest('That household does not exist.');
      }
      if (camper && !household.members.some(m => m.isGuardian)) {
        throw badRequest(CAMPER_NEEDS_GUARDIAN);
      }
      await assertMayJoin(actor, household, { dateOfBirth: input.dateOfBirth ?? null }, isGuardian);

      return {
        householdId: input.householdId,
        relationship: creationRelationshipOf(input.relationship, isGuardian, isGuardianRole(input.roles)),
        isGuardian,
        canPickup,
      };
    }
    if (input.newHouseholdName !== undefined) {
      if (camper) {
        throw badRequest(CAMPER_NEEDS_GUARDIAN);
      }
      await assertMayJoin(actor, undefined, { dateOfBirth: input.dateOfBirth ?? null }, isGuardian);

      return {
        newHouseholdName: input.newHouseholdName,
        relationship: creationRelationshipOf(input.relationship, isGuardian, isGuardianRole(input.roles)),
        isGuardian,
        canPickup,
      };
    }
    if (camper) {
      throw badRequest(CAMPER_NEEDS_GUARDIAN);
    }

    return undefined;
  }

  /**
   * Refuses (409) to take a guardian out of a household when that leaves campers in it with no guardian. Read-only, so callers can
   * run it before they write.
   */
  async function assertCanLeave(
    actor: Pick<Actor, 'userId' | 'orgId'>,
    household: HouseholdRecord,
    personId: string,
  ): Promise<void> {
    const removed = household.members.find(m => m.personId === personId);
    if (!removed?.isGuardian) {
      return;
    }
    const others = household.members.filter(m => m.personId !== personId);
    if (others.some(m => m.isGuardian)) {
      return;
    }
    const companions = await people.getMany(
      actor.userId,
      actor.orgId,
      others.map(m => m.personId),
    );
    if (companions.some(p => p.roles.includes('camper'))) {
      throw conflict('A camper needs a parent or guardian in this household. Link another guardian first.');
    }
  }

  /**
   * The households this person is a guardian in, each checked first: ending their custody must not leave campers there with no
   * guardian, and clearing pick-up needs its own permission.
   */
  async function custodyOf(actor: Actor, personId: string): Promise<{ householdId: string; relationship: string }[]> {
    const households = await people.householdsOf(actor.userId, actor.orgId, personId);
    const custody: { householdId: string; relationship: string }[] = [];
    for (const household of households) {
      const member = household.members.find(m => m.personId === personId);
      if (member?.isGuardian) {
        if (member.canPickup) {
          assertAllowed(actor, 'people:authorise_pickup');
        }
        await assertCanLeave(actor, household, personId);
        custody.push({ householdId: household.id, relationship: member.relationship });
      }
    }

    return custody;
  }

  const service: PeopleService = {
    async headcount(actor): Promise<CampHeadcount> {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'people:read', { assignedToClass: scope === null ? undefined : true });
      const counts = await people.headcount(actor.userId, actor.orgId, await todayFor(actor), STAFF_ROLES);
      if (scope === null) {
        return { ...counts, membership: seesCustody(actor) ? counts.membership : null };
      }
      // A teacher counts only its own campers: few enough to read.
      const own = (await people.getMany(actor.userId, actor.orgId, [...scope.camperIds])).filter(
        p => p.archivedAt === null,
      );
      const listed = await summarise(actor, own);
      const membership = { valid: 0, notStarted: 0, expired: 0, none: 0 };
      for (const { status } of listed) {
        membership[
          status === 'not_started' ? 'notStarted' : status === 'valid' || status === 'expired' ? status : 'none'
        ] += 1;
      }

      return {
        people: listed.length,
        staff: own.filter(p => p.roles.some(role => (STAFF_ROLES as readonly string[]).includes(role))).length,
        membership: seesCustody(actor) ? membership : null,
      };
    },

    async list(actor, query?: PersonListQuery): Promise<PersonSummary[]> {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'people:read', { assignedToClass: scope === null ? undefined : true });
      const orgId = actor.orgId;
      const term = query?.query?.trim() ?? '';
      const role = query?.role;
      const found =
        term === ''
          ? await people.list(actor.userId, orgId, { role, includeArchived: query?.includeArchived === true })
          : (await people.search(actor.userId, orgId, term, MAX_SEARCH_RESULTS)).filter(
              p => role === undefined || p.roles.includes(role),
            );
      const records = scope === null ? found : found.filter(p => scope.camperIds.has(p.id));

      return summarise(actor, records);
    },

    async familiesOf(actor, personIds) {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'people:read', { assignedToClass: scope === null ? undefined : true });
      assertAllowed(actor, 'people:read_child_details', { assignedToClass: scope === null ? undefined : true });
      const households = await people.householdsWith(actor.userId, actor.orgId, personIds);
      const memberIds = [...new Set(households.flatMap(h => h.members.map(m => m.personId)))];
      const records = await people.getMany(actor.userId, actor.orgId, memberIds);
      const campers = new Map(
        records
          .filter(p => p.archivedAt === null && p.roles.includes('camper') && (scope?.camperIds.has(p.id) ?? true))
          .map(p => [p.id, { id: p.id, givenName: p.givenName, familyName: p.familyName }] as const),
      );
      const families = new Map<string, CardFamily>();
      for (const personId of personIds) {
        const household = households.find(h => h.members.some(m => m.personId === personId));
        if (household) {
          families.set(personId, {
            name: household.name,
            campers: household.members.flatMap(m => (m.personId === personId ? [] : (campers.get(m.personId) ?? []))),
          });
        }
      }

      return families;
    },

    async findForCheckIn(actor, query) {
      assertAllowed(actor, 'attendance:record');
      const found = await people.search(actor.userId, actor.orgId, query.trim(), MAX_SEARCH_RESULTS);
      const ids = found.map(p => p.id);
      const [ms, onSite, today] = await Promise.all([
        memberships.forPeople(actor.userId, actor.orgId, ids),
        onSiteByPerson(attendance, actor, ids),
        todayFor(actor),
      ]);

      return found.map(p => ({
        ...toSummary(
          p,
          ms.filter(m => m.personId === p.id),
          onSite.has(p.id),
          today,
          true,
        ),
        roles: [],
      }));
    },

    async listPage(actor, query = {}): Promise<PersonPage> {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'people:read', { assignedToClass: scope === null ? undefined : true });
      const filter = personPageFilter(query, scope);
      // The count and the page read the same filter, so the total counts every match, not only the rows on this page.
      const total = await people.countPeople(actor.userId, actor.orgId, filter);
      const span = pageSpan(total, query.page ?? 1, query.pageSize);
      const records = total === 0 ? [] : await people.listPeoplePage(actor.userId, actor.orgId, filter, span);

      return {
        people: await summarise(actor, records),
        total,
        page: span.page,
        pageSize: span.pageSize,
        pageCount: span.pageCount,
        from: span.from,
        to: span.to,
      };
    },

    async get(actor, id) {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'people:read', { assignedToClass: assignedTo(scope, id) });
      const record = await people.get(actor.userId, actor.orgId, id);
      if (!record) {
        throw notFound('Person not found');
      }

      return personView(actor, record, await todayFor(actor));
    },

    async updateEmergencyContact(actor, id, input) {
      // A guardian of the household may edit (with read access and not in an archived camp). Anyone else needs people:update, which
      // is checked first, so a refusal does not reveal whether the person exists.
      const guardian = await isGuardianOf(actor, id);
      if (!(guardian && !actor.archived && can(actor, 'people:read'))) {
        assertAllowed(actor, 'people:update');
      }
      if (!(await people.get(actor.userId, actor.orgId, id))) {
        throw notFound('Person not found');
      }
      await guard(() => people.setEmergencyContact(actor, id, contactRecordOf(input)));
    },

    async create(actor, input) {
      assertAllowed(actor, 'people:create');
      if (input.roles.length === 0) {
        throw badRequest(CHOOSE_ROLE);
      }
      // A date of birth and a phone are required, so a missing one is refused here (undefined is a missing value, not a skipped one).
      const birth = RequiredDateOfBirthSchema.safeParse(input.dateOfBirth);
      if (!birth.success) {
        throw badRequest(firstMessage(birth.error, 'Enter the date of birth.'));
      }
      const tel = PersonPhoneSchema.safeParse(input.phone);
      if (!tel.success) {
        throw badRequest(firstMessage(tel.error, 'Enter a phone number.'));
      }
      if (input.householdId !== undefined && input.newHouseholdName !== undefined) {
        throw badRequest('Choose an existing household or name a new one, not both.');
      }
      const link = await householdLinkFor(actor, input);
      const record = await guard(() =>
        people.create(
          actor,
          {
            givenName: input.givenName,
            familyName: input.familyName,
            dateOfBirth: birth.data,
            email: emailOrNull(input.email ?? null),
            phone: tel.data,
            roles: input.roles,
            emergencyContact: contactRecordOf(input.emergencyContact),
          },
          link,
        ),
      );

      return personView(actor, record, await todayFor(actor));
    },

    async update(actor, id, patch) {
      assertAllowed(actor, 'people:update');
      const orgId = actor.orgId;
      if (patch.roles !== undefined && patch.roles.length === 0) {
        throw badRequest(CHOOSE_ROLE);
      }
      assertBirthAndPhone(patch.dateOfBirth, patch.phone);
      const before = await people.get(actor.userId, orgId, id);
      if (!before) {
        throw notFound('Person not found');
      }
      if (patch.roles?.includes('camper') && !(await hasGuardianHousehold(actor, id))) {
        throw badRequest(CAMPER_NEEDS_GUARDIAN);
      }
      // Custody follows the Parent role: removing the role ends it. Checked before anything is written.
      await assertMayChangeRoles(actor, before, patch.roles);
      await assertMayChangeEmail(actor, before, patch.email);
      const losesRole = patch.roles !== undefined && isGuardianRole(before.roles) && !isGuardianRole(patch.roles);
      const custody = losesRole ? await custodyOf(actor, id) : [];
      const record = await guard(() => people.update(actor, id, toPatchRecord(patch)));
      for (const { householdId, relationship } of custody) {
        await guard(() =>
          people.link(actor, { householdId, personId: id, relationship, isGuardian: false, canPickup: false }),
        );
      }

      return personView(actor, record, await todayFor(actor));
    },

    async updateWithHousehold(actor, id, patch, household) {
      if (household === undefined) {
        return service.update(actor, id, patch);
      }
      assertAllowed(actor, 'people:update');
      const record = await people.get(actor.userId, actor.orgId, id);
      if (!record) {
        throw notFound('Person not found');
      }
      // Refused before the household moves.
      await assertMayChangeRoles(actor, record, patch.roles);
      await assertMayChangeEmail(actor, record, patch.email);
      // The household moves first, so a refused household change (a camper's guardian rule, 400 or 409) saves nothing.
      const before = (await people.householdsOf(actor.userId, actor.orgId, id))[0];
      await service.setHousehold(actor, id, household, patch.roles);
      try {
        return await service.update(actor, id, patch);
      } catch (error) {
        // The details were refused after the household moved: put the household back, then report the original refusal.
        await restoreHousehold(actor, id, before);
        throw error;
      }
    },

    async erase(actor, id) {
      assertAllowed(actor, 'data:erase');
      if (!(await people.get(actor.userId, actor.orgId, id))) {
        throw notFound('Person not found');
      }
      await guard(() => people.erase(actor, id));
    },

    async archive(actor, id) {
      assertAllowed(actor, 'people:delete');
      const orgId = actor.orgId;
      if (!(await people.get(actor.userId, orgId, id))) {
        throw notFound('Person not found');
      }
      if (await attendance.openFor(actor.userId, orgId, id)) {
        throw conflict('Check them out before archiving.');
      }
      // Archive first: if the badge revoke then fails, scans still refuse an archived person.
      const at = clock().toISOString();
      await guard(() => people.archive(actor, id, at));
      await guard(() => credentials.revoke(actor, id, at));
    },

    async createHousehold(actor, input) {
      assertAllowed(actor, 'people:create');
      const record = await guard(() => people.createHousehold(actor, input.name));

      return (await toHouseholds(people, actor, [record], seesCustody(actor)))[0];
    },

    async linkToHousehold(actor, input: HouseholdLinkInput) {
      assertAllowed(actor, 'people:update');
      if (input.canPickup && !input.isGuardian) {
        throw badRequest(PICKUP_NEEDS_GUARDIAN);
      }
      const orgId = actor.orgId;
      const person = await people.get(actor.userId, orgId, input.personId);
      if (!person) {
        throw notFound('Person not found');
      }
      // Authorising pickup is its own permission. It is needed whenever the flag is set, or cleared from a person who has it.
      const household = await people.getHousehold(actor.userId, actor.orgId, input.householdId);
      const hadPickup = household?.members.find(m => m.personId === input.personId)?.canPickup ?? false;
      if (input.canPickup || hadPickup) {
        assertAllowed(actor, 'people:authorise_pickup');
      }
      if (household) {
        await assertMayJoin(actor, household, person, input.isGuardian);
      }
      const record = await guard(() =>
        people.link(actor, {
          householdId: input.householdId,
          personId: input.personId,
          relationship: input.relationship,
          isGuardian: input.isGuardian,
          canPickup: input.canPickup,
        }),
      );

      return (await toHouseholds(people, actor, [record], seesCustody(actor)))[0];
    },

    async unlinkFromHousehold(actor, householdId, personId) {
      assertAllowed(actor, 'people:update');
      const orgId = actor.orgId;
      const household = await people.getHousehold(actor.userId, orgId, householdId);
      if (!household) {
        throw notFound('Household not found');
      }
      await assertCanLeave(actor, household, personId);
      const record = await guard(() => people.unlink(actor, householdId, personId));

      return (await toHouseholds(people, actor, [record], seesCustody(actor)))[0];
    },

    async setHousehold(actor, personId, input, roles) {
      assertAllowed(actor, 'people:update');
      const orgId = actor.orgId;
      const record = await people.get(actor.userId, orgId, personId);
      if (!record) {
        throw notFound('Person not found');
      }
      const finalRoles = roles ?? record.roles;
      const camper = finalRoles.includes('camper');
      const newName = input.newHouseholdName?.trim() ?? '';
      if (input.householdId !== undefined && newName !== '') {
        throw badRequest('Choose an existing household or name a new one, not both.');
      }
      const current: HouseholdRecord | undefined = (await people.householdsOf(actor.userId, orgId, personId))[0];

      if (input.householdId === undefined && newName === '') {
        // Neither an existing household nor a name: the person leaves the household they are in.
        if (!current) {
          return;
        }
        if (camper) {
          throw badRequest(CAMPER_NEEDS_GUARDIAN);
        }
        await assertCanLeave(actor, current, personId);
        await guard(() => people.unlink(actor, current.id, personId));

        return;
      }

      if (current && input.householdId === current.id) {
        // Still in the same household: the relationship and the responsibility can change. A blank relationship keeps the current one.
        const member = current.members.find(m => m.personId === personId);
        const relationship = input.relationship?.trim() || member?.relationship || '';
        // The mark follows the Parent role: gaining it makes them a guardian and losing it ends that. A posted responsibility wins.
        const gained = !isGuardianRole(record.roles) && isGuardianRole(finalRoles);
        const flags =
          input.responsibility !== undefined || gained || !isGuardianRole(finalRoles)
            ? flagsFor(finalRoles, input.responsibility ?? 'guardian')
            : { isGuardian: member?.isGuardian ?? true, canPickup: member?.canPickup ?? false };
        if (member?.isGuardian && !flags.isGuardian) {
          await assertCanLeave(actor, current, personId);
        }
        const unchanged =
          relationship === member?.relationship &&
          flags.isGuardian === (member?.isGuardian ?? false) &&
          flags.canPickup === (member?.canPickup ?? false);
        if (unchanged || relationship === '') {
          return;
        }
        // Authorising pickup is its own permission, needed to grant it or to clear it from someone who has it.
        if (flags.canPickup || member?.canPickup) {
          assertAllowed(actor, 'people:authorise_pickup');
        }
        await assertMayJoin(actor, current, record, flags.isGuardian);
        await guard(() =>
          people.link(actor, {
            householdId: current.id,
            personId,
            relationship,
            isGuardian: flags.isGuardian,
            canPickup: flags.canPickup,
          }),
        );

        return;
      }

      // Joining a household: an existing one, or a new one with this name. Everything is checked before anything is written.
      const moveFlags = flagsFor(finalRoles, input.responsibility ?? 'guardian');
      const relationship = creationRelationshipOf(input.relationship, moveFlags.isGuardian, isGuardianRole(finalRoles));
      let existingId: string | undefined;
      if (input.householdId !== undefined) {
        const target = await people.getHousehold(actor.userId, orgId, input.householdId);
        if (!target) {
          throw badRequest('That household does not exist.');
        }
        if (camper && !target.members.some(m => m.personId !== personId && m.isGuardian)) {
          throw badRequest(CAMPER_NEEDS_GUARDIAN);
        }
        await assertMayJoin(actor, target, record, moveFlags.isGuardian);
        existingId = target.id;
      } else {
        assertAllowed(actor, 'people:create');
        if (camper) {
          throw badRequest(CAMPER_NEEDS_GUARDIAN);
        }
        await assertMayJoin(actor, undefined, record, moveFlags.isGuardian);
      }
      if (current) {
        await assertCanLeave(actor, current, personId);
      }
      const householdId = existingId ?? (await guard(() => people.createHousehold(actor, newName))).id;
      // A move does not carry pick-up authority over: the person is linked afresh, and pick-up needs its own grant.
      await guard(() =>
        people.link(actor, {
          householdId,
          personId,
          relationship,
          isGuardian: moveFlags.isGuardian,
          canPickup: false,
        }),
      );
      if (current) {
        await guard(() => people.unlink(actor, current.id, personId));
      }
    },

    async getHousehold(actor, id) {
      // Households name people outside a teacher's classes, so a teacher is refused them (assignedToClass: false).
      assertAllowed(actor, 'people:read', {
        assignedToClass: (await instructorScopeOf(classes, actor)) === null ? undefined : false,
      });
      const record = await people.getHousehold(actor.userId, actor.orgId, id);
      if (!record) {
        throw notFound('Household not found');
      }

      return (await toHouseholds(people, actor, [record], seesCustody(actor)))[0];
    },

    async listHouseholds(actor) {
      assertAllowed(actor, 'people:read', {
        assignedToClass: (await instructorScopeOf(classes, actor)) === null ? undefined : false,
      });

      return toHouseholds(people, actor, await people.listHouseholds(actor.userId, actor.orgId), seesCustody(actor));
    },
  };

  return service;
}
