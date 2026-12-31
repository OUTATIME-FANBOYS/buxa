import {
  can,
  credentialPayload,
  parseCredentialPayload,
  type Actor,
  isVolunteerView,
  type LocalDate,
} from '@buxa/domain';
import { assertAllowed } from '../shared/auth/authorize';
import { badgeContext, isBadgeKeyError, type SealedToken } from './badgeCipher';
import { conflict, forbidden, HttpError, notFound } from '../shared/http/errors';
import { generateCredentialToken, hashCredentialToken } from './qrTokens';
import { campToday } from '../shared/campDay';
import { guard } from '../shared/errors';
import { campZone, toSummary } from '../shared/views';
import type { PeopleRepository, PersonRecord } from '../people/PeopleRepository';
import { guardedChildIds } from './badgeAccess';
import type {
  BadgeReveal,
  CredentialService,
  CredentialServiceDeps,
  ProfileBadge,
  ScanResult,
} from './CredentialService';

const UNKNOWN: ScanResult = { kind: 'unknown' };

/** The message for a server with no badge key. It names the setting, never its value. */
const NOT_CONFIGURED =
  'Badge encryption is not configured on this server (BADGE_ENCRYPTION_KEY). Badges cannot be issued or shown until it is set.';

/** Runs a cipher call. A missing or wrong-sized key is an operator problem, so the client gets a 503 that names no secret. */
function withBadgeKey<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (isBadgeKeyError(error)) {
      throw new HttpError(503, NOT_CONFIGURED);
    }
    throw error;
  }
}

/** The people a signed-in user is explicitly linked to (their own records), and the children they guard. */
async function linkedPeople(
  people: PeopleRepository,
  actor: Actor,
  today: LocalDate,
): Promise<{ mine: PersonRecord[]; childIds: string[] }> {
  const mine = await people.linkedTo(actor.userId, actor.orgId);

  return { mine, childIds: await guardedChildIds(people, actor, mine, today) };
}

export function createCredentialService(deps: CredentialServiceDeps): CredentialService {
  const { credentials, people, memberships, attendance, orgs, clock, cipher } = deps;

  const todayFor = async (actor: Actor): Promise<LocalDate> => campToday(clock, await campZone(orgs, actor));

  const sealFor = (token: string, orgId: string, personId: string): SealedToken =>
    withBadgeKey(() => cipher.seal(token, badgeContext(orgId, personId)));

  /** Reads the active badge (audited with `action`), then opens its encrypted copy. */
  async function reveal(actor: Actor, personId: string, action: 'badge.view' | 'badge.reprint'): Promise<BadgeReveal> {
    const revealed = await guard(() => credentials.reveal(actor, personId, action));
    if (!revealed) {
      throw notFound('This person has no active badge.');
    }
    if (!revealed.sealed) {
      return { kind: 'reissue' };
    }
    const sealed = revealed.sealed;
    const token = withBadgeKey(() => cipher.open(sealed, badgeContext(actor.orgId, personId)));

    return { kind: 'shown', payload: credentialPayload(token) };
  }

  return {
    async issue(actor, personId) {
      assertAllowed(actor, 'credentials:manage');
      const orgId = actor.orgId;
      const person = await people.get(actor.userId, orgId, personId);
      if (!person) {
        throw notFound('Person not found');
      }
      if (person.archivedAt !== null) {
        throw conflict('Archived people cannot have a badge.');
      }

      // The token exists only here and in the response, and in encrypted form in storage. Storage gets its hash for lookup.
      // The repository revokes any previous badge in the same step (and wipes its encrypted copy).
      const token = generateCredentialToken();
      const sealed = sealFor(token, orgId, personId);
      const record = await guard(() =>
        credentials.issue(actor, personId, hashCredentialToken(token), clock().toISOString(), sealed),
      );

      return {
        credentialId: record.id,
        token,
        payload: credentialPayload(token),
        issuedAt: record.issuedAt,
      };
    },

    async revoke(actor, personId) {
      assertAllowed(actor, 'credentials:manage');
      if (!(await people.get(actor.userId, actor.orgId, personId))) {
        throw notFound('Person not found');
      }
      await guard(() => credentials.revoke(actor, personId, clock().toISOString()));
    },

    async show(actor, personId) {
      if (!can(actor, 'credentials:manage')) {
        const { mine, childIds } = await linkedPeople(people, actor, await todayFor(actor));
        const allowed = mine.some(self => self.id === personId) || childIds.includes(personId);
        if (!allowed) {
          throw forbidden('You can only show your own badge, or the badge of a child in your household.');
        }
      }

      return reveal(actor, personId, 'badge.view');
    },

    async reprint(actor, personId) {
      assertAllowed(actor, 'credentials:manage');

      return reveal(actor, personId, 'badge.reprint');
    },

    async badgesFor(actor) {
      const { mine, childIds } = await linkedPeople(people, actor, await todayFor(actor));
      const selfIds = new Set(mine.map(self => self.id));
      const childIdsOnly = childIds.filter(id => !selfIds.has(id));
      const ids = [...selfIds, ...childIdsOnly];
      if (ids.length === 0) {
        return [];
      }
      const [records, active] = await Promise.all([
        people.getMany(actor.userId, actor.orgId, ids),
        credentials.withActive(actor.userId, actor.orgId, ids),
      ]);
      const badges: ProfileBadge[] = records
        .filter(record => selfIds.has(record.id) || record.archivedAt === null)
        .map(record => ({
          personId: record.id,
          name: `${record.givenName} ${record.familyName}`,
          roles: record.roles,
          hasActiveBadge: active.has(record.id),
          self: selfIds.has(record.id),
        }));

      return badges.sort((a, b) => Number(b.self) - Number(a.self));
    },

    async scan(actor, raw) {
      // A scan is a check-in step: the people who record attendance may scan, nobody else.
      assertAllowed(actor, 'attendance:record');
      const orgId = actor.orgId;
      const token = parseCredentialPayload(raw);
      if (token === null) {
        return UNKNOWN;
      }

      const personId = await credentials.resolve(actor.userId, orgId, hashCredentialToken(token));
      if (personId === null) {
        return UNKNOWN;
      }
      const person = await people.get(actor.userId, orgId, personId);
      if (!person || person.archivedAt !== null) {
        return UNKNOWN;
      }

      const today = campToday(clock, await campZone(orgs, actor));
      const [ms, open] = await Promise.all([
        memberships.forPerson(actor.userId, orgId, personId),
        attendance.openFor(actor.userId, orgId, personId),
      ]);

      const summary = toSummary(person, ms, open !== null, today, true);

      return { kind: 'person', person: isVolunteerView(actor) ? { ...summary, roles: [] } : summary };
    },
  };
}
