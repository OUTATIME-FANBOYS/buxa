import { STAFF_ROLES } from '@buxa/domain';
import type { OnSiteTotals, VisitorDays } from './AttendanceService';
import {
  ATTENDANCE_FIELD_LABELS,
  type AttendanceEntry,
  type AttendanceFilter,
  type CheckInInput,
  type CheckOutInput,
  type CorrectVisitInput,
} from '@buxa/contracts';
import {
  can,
  decideCheckIn,
  decideCheckOut,
  decideVisitCorrection,
  isMinor,
  isVolunteerView,
  onSiteAction,
  personAccess,
  teachesVisit,
  toLocalDate,
  type Actor,
  type LocalDate,
} from '@buxa/domain';
import {
  CAMP_TIME_ZONE_HEADER,
  csvFieldValue,
  encodeCsv,
  ON_SITE_PAGE_SIZE,
  orderFields,
  pageOf,
  sessionsOpenOn,
  type OnSitePage,
  type OnSiteQuery,
} from '@buxa/shared';
import { filterOnSite, placesOf } from './onSiteFilter';
import { assertAllowed } from '../shared/auth/authorize';
import { badRequest, notFound } from '../shared/http/errors';
import { withReadScope } from '../shared/readScope';
import {
  isAlreadyCheckedIn,
  isNotOnSite,
  MAX_LOG_ROWS,
  type AttendanceQuery,
  type CheckInRecord,
} from './AttendanceRepository';
import { assignedTo, instructorScopeOf, type InstructorScope } from '../classes/instructorScope';
import { localDaysWindow } from '../shared/campDay';
import { campZone, toSummary } from '../shared/views';
import { toEntries, authorisedCollectors, pickupOptionsFor, pickupOptionsForMany } from './visits';
import { closeCamperVisitsEverywhere } from './autoCheckOut';
import type {
  AttendanceService,
  AttendanceServiceDeps,
  CheckInResult,
  CheckOutResult,
  CorrectVisitResult,
  OnSiteEntry,
} from './AttendanceService';

/** Wide enough to hold every visit a person can have. */
const EARLIEST = '1900-01-01T00:00:00.000Z';
const LATEST = '9999-12-31T23:59:59.999Z';

export function createAttendanceService(deps: AttendanceServiceDeps): AttendanceService {
  const { attendance, classes, groups, people, memberships, orgs, clock } = deps;

  /**
   * The session a check-in names, or null for a camp-day visit. A named session must be one of the camp's. When the camp has a
   * session in progress today, a check-in must name one: a per-session check-in has to say which session the camper attends.
   */
  async function sessionOf(actor: Actor, sessionId: string | undefined, today: LocalDate): Promise<string | null> {
    const sessions = await classes.listSessions(actor.userId, actor.orgId);
    if (sessionId !== undefined) {
      if (!sessions.some(s => s.id === sessionId)) {
        throw badRequest('Choose a session from the list.');
      }

      return sessionId;
    }
    if (sessionsOpenOn(sessions, today).length > 0) {
      throw badRequest('Choose the session this camper is attending.');
    }

    return null;
  }

  /** Whether the person has an active assignment (a group and a room) in the session. */
  async function isAssignedIn(actor: Actor, sessionId: string, personId: string): Promise<boolean> {
    const assignments = await groups.listAssignments(actor.userId, actor.orgId, sessionId);

    return assignments.some(a => a.personId === personId);
  }

  /** Records for the filter's camp-local days, newest first. */
  async function recordsFor(
    actor: Pick<Actor, 'userId' | 'orgId'>,
    filter: AttendanceFilter,
    timeZone: string,
  ): Promise<CheckInRecord[]> {
    const query: AttendanceQuery = {
      ...localDaysWindow(filter.from, filter.to, timeZone),
      personId: filter.personId,
      sessionId: filter.sessionId,
      classId: filter.classId,
      method: filter.method,
      checkedInBy: filter.checkedInBy,
      role: filter.role,
      onSiteOnly: filter.onSiteOnly === true || filter.status === 'on_site',
      checkedOutOnly: filter.status === 'checked_out',
    };

    return attendance.log(actor.userId, actor.orgId, query);
  }

  /**
   * Visits as the screens show them. Who collected a child is a guardian's name, so it is withheld from anyone without
   * people:read_contact (staff and above see it; a teacher and a volunteer do not).
   */
  async function entriesOf(actor: Actor, records: CheckInRecord[]): Promise<AttendanceEntry[]> {
    const entries = await toEntries(deps, actor, records);
    // A volunteer gets the visit's times and session only: no staff names, notes, reasons, class or collector.
    if (isVolunteerView(actor)) {
      return entries.map(e => ({
        ...e,
        checkedInByName: null,
        checkedOutByName: null,
        collectedByName: null,
        overrideReason: null,
        note: null,
        className: null,
      }));
    }

    return can(actor, 'people:read_contact') ? entries : entries.map(e => ({ ...e, collectedByName: null }));
  }

  /**
   * Keeps only the records a teacher may see: its campers' visits to a session and a class it teaches (teachesVisit, the same
   * teaching rule as My classes). Null scope (not a teacher) keeps everything.
   */
  const inScope = (scope: InstructorScope | null, records: CheckInRecord[]): CheckInRecord[] =>
    scope === null ? records : records.filter(r => scope.camperIds.has(r.personId) && teachesVisit(scope.teaching, r));

  /** Whether check-out may offer guardian names: contact readers, and a volunteer, who cannot check a child out without them. */
  const seesPickups = (actor: Actor): boolean => can(actor, 'people:read_contact') || isVolunteerView(actor);

  /** The open visits the actor may see, oldest arrival first. A volunteer's carry no class, so none is shown or filtered by. */
  async function openVisits(actor: Actor): Promise<CheckInRecord[]> {
    const scope = await instructorScopeOf(classes, actor);
    assertAllowed(actor, onSiteAction(actor), { assignedToClass: scope === null ? undefined : true });
    const visits = inScope(scope, await attendance.onSite(actor.userId, actor.orgId));

    return isVolunteerView(actor) ? visits.map(v => ({ ...v, classId: null, className: null })) : visits;
  }

  const todayAt = async (actor: Actor): Promise<LocalDate> => toLocalDate(clock(), await campZone(orgs, actor));

  const peopleOf = async (actor: Actor, records: readonly CheckInRecord[]) => {
    const ids = [...new Set(records.map(r => r.personId))];

    return new Map((await people.getMany(actor.userId, actor.orgId, ids)).map(p => [p.id, p] as const));
  };

  /** These visits as the On site list shows them, in the order given. */
  async function describeVisits(
    actor: Actor,
    records: CheckInRecord[],
    byId: Awaited<ReturnType<typeof peopleOf>>,
  ): Promise<OnSiteEntry[]> {
    if (records.length === 0) {
      return [];
    }
    const orgId = actor.orgId;
    const zone = await campZone(orgs, actor);
    const today = toLocalDate(clock(), zone);
    const ids = [...new Set(records.map(r => r.personId))];
    const [groups, entries] = await Promise.all([
      memberships.forPeople(actor.userId, orgId, ids),
      entriesOf(actor, records),
    ]);

    // Minor status and pick-up names are for check-out: without them the screen reads minor status as unknown.
    const seeContact = seesPickups(actor);
    // Only a child has pick-up options. They are looked up for all of them at once, not one child at a time.
    const minors = seeContact
      ? records.flatMap(r => {
          const person = byId.get(r.personId);

          return person && isMinor(person, today) === true ? [person.id] : [];
        })
      : [];
    const pickups = await pickupOptionsForMany(people, actor, minors);
    const result: OnSiteEntry[] = [];
    for (const [index, record] of records.entries()) {
      const person = byId.get(record.personId);
      if (!person) {
        continue;
      }
      const summary = toSummary(
        person,
        groups.filter(m => m.personId === person.id),
        // Each of these is an open visit, so there is nothing to look up.
        true,
        today,
        true,
      );
      result.push({
        entry: entries[index],
        person: isVolunteerView(actor) ? { ...summary, roles: [] } : summary,
        isMinor: seeContact ? isMinor(person, today) : null,
        pickupOptions: pickups.get(person.id) ?? [],
        earlierDay: toLocalDate(new Date(record.checkedInAt), zone) < today,
      });
    }

    return result;
  }

  /** Everyone on site, oldest arrival first. */
  async function onSiteEntries(actor: Actor): Promise<OnSiteEntry[]> {
    const records = await openVisits(actor);

    return describeVisits(actor, records, await peopleOf(actor, records));
  }

  /** One page of the list. Everyone is read to filter; only the page shown gets contacts, statuses and staff names. */
  async function onSitePageOf(actor: Actor, query: OnSiteQuery): Promise<OnSitePage> {
    const records = await openVisits(actor);
    const [byId, zone, today] = await Promise.all([peopleOf(actor, records), campZone(orgs, actor), todayAt(actor)]);
    const candidates = records.flatMap(record => {
      const person = byId.get(record.personId);
      const earlierDay = toLocalDate(new Date(record.checkedInAt), zone) < today;

      return person ? [{ record, person, earlierDay }] : [];
    });
    const { matching, who } = filterOnSite(candidates, query);
    const view = pageOf(matching, query.page, ON_SITE_PAGE_SIZE);

    return {
      entries: await describeVisits(
        actor,
        view.items.map(c => c.record),
        byId,
      ),
      total: candidates.length,
      matching: matching.length,
      page: view.page,
      pageCount: view.pageCount,
      from: view.from,
      to: view.to,
      who,
      places: placesOf(candidates.map(c => c.record)),
      earlierCount: candidates.filter(c => c.earlierDay).length,
    };
  }

  return {
    async checkInSessions(actor) {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'attendance:record', { assignedToClass: scope === null ? undefined : true });
      const timeZone = await campZone(orgs, actor);

      return sessionsOpenOn(await classes.listSessions(actor.userId, actor.orgId), toLocalDate(clock(), timeZone));
    },

    async checkIn(actor, input: CheckInInput): Promise<CheckInResult> {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'attendance:record', { assignedToClass: assignedTo(scope, input.personId) });
      const orgId = actor.orgId;
      const person = await people.get(actor.userId, orgId, input.personId);
      if (!person) {
        throw notFound('Person not found');
      }
      if (person.archivedAt !== null) {
        return { ok: false, reason: 'archived' };
      }

      const timeZone = await campZone(orgs, actor);
      const now = clock();
      const sessionId = await sessionOf(actor, input.sessionId, toLocalDate(now, timeZone));
      const sessionUnassigned = sessionId !== null && !(await isAssignedIn(actor, sessionId, input.personId));
      const [open, ms] = await Promise.all([
        attendance.openFor(actor.userId, orgId, input.personId),
        memberships.forPerson(actor.userId, orgId, input.personId),
      ]);
      const decision = decideCheckIn({
        status: personAccess(ms, toLocalDate(now, timeZone)).status,
        onSiteSince: open?.checkedInAt ?? null,
        canOverride: can(actor, 'attendance:override'),
        overrideReason: input.overrideReason,
      });

      if (decision.kind === 'refuse') {
        if (decision.reason === 'already_on_site') {
          return { ok: false, reason: 'already_on_site', since: decision.since };
        }
        if (decision.reason === 'not_valid') {
          return { ok: false, reason: 'not_valid', status: decision.status, canOverride: decision.canOverride };
        }

        return { ok: false, reason: 'override_needs_reason' };
      }

      const overridden = decision.kind === 'allow_override';
      const at = now.toISOString();
      try {
        const record = await attendance.checkIn(actor, {
          personId: input.personId,
          at,
          method: input.method,
          overrideReason: decision.kind === 'allow_override' ? decision.reason : null,
          note: input.note ?? null,
          sessionId,
          sessionUnassigned,
        });
        const [entry] = await entriesOf(actor, [record]);

        return { ok: true, entry, overridden, unassigned: sessionUnassigned };
      } catch (error) {
        // Another check-in won a race between the read above and this write: report it as the already-on-site answer.
        if (!isAlreadyCheckedIn(error)) {
          throw error;
        }
        const current = await attendance.openFor(actor.userId, orgId, input.personId);

        return { ok: false, reason: 'already_on_site', since: current?.checkedInAt ?? at };
      }
    },

    async checkOut(actor, input: CheckOutInput): Promise<CheckOutResult> {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'attendance:record', { assignedToClass: assignedTo(scope, input.personId) });
      const orgId = actor.orgId;
      const person = await people.get(actor.userId, orgId, input.personId);
      if (!person) {
        throw notFound('Person not found');
      }

      const timeZone = await campZone(orgs, actor);
      const now = clock();
      const minor = isMinor(person, toLocalDate(now, timeZone));
      const open = await attendance.openFor(actor.userId, orgId, input.personId);

      let collectedBy: { personId: string; canPickup: boolean } | null = null;
      if (input.collectedByPersonId !== undefined) {
        const collector = await people.get(actor.userId, orgId, input.collectedByPersonId);
        if (!collector) {
          throw badRequest('Choose who is collecting from the list.');
        }
        const authorised = await authorisedCollectors(people, actor, input.personId);
        collectedBy = { personId: collector.id, canPickup: authorised.has(collector.id) };
      }

      const decision = decideCheckOut({
        onSite: open !== null,
        isMinor: minor,
        collectedBy,
        canOverride: can(actor, 'attendance:override'),
        overrideReason: input.overrideReason,
      });

      if (decision.kind === 'refuse') {
        if (decision.reason === 'not_on_site') {
          return { ok: false, reason: 'not_on_site' };
        }
        if (decision.reason === 'override_needs_reason') {
          return { ok: false, reason: 'override_needs_reason' };
        }
        // The guardians a child can be collected by are guardian names: see seesPickups.
        const guardians = seesPickups(actor) ? await pickupOptionsFor(people, actor, input.personId) : [];

        return { ok: false, reason: decision.reason, canOverride: decision.canOverride, guardians };
      }

      try {
        const record = await attendance.checkOut(actor, {
          personId: input.personId,
          at: now.toISOString(),
          collectedByPersonId: collectedBy?.personId ?? null,
          overrideReason: decision.kind === 'allow_override' ? decision.reason : null,
          note: input.note ?? null,
        });
        const [entry] = await entriesOf(actor, [record]);

        return { ok: true, entry, overridden: decision.kind === 'allow_override' };
      } catch (error) {
        if (isNotOnSite(error)) {
          return { ok: false, reason: 'not_on_site' };
        }
        throw error;
      }
    },

    async correctVisit(actor, input: CorrectVisitInput): Promise<CorrectVisitResult> {
      assertAllowed(actor, 'attendance:override');
      const decision = decideVisitCorrection({
        checkedInAt: input.checkedInAt,
        checkedOutAt: input.checkedOutAt,
        reason: input.reason,
        now: clock(),
      });
      if (decision.kind === 'refuse') {
        return { ok: false, reason: decision.reason };
      }
      const outcome = await attendance.correctVisit(actor, {
        visitId: input.visitId,
        checkedInAt: new Date(input.checkedInAt).toISOString(),
        checkedOutAt: new Date(input.checkedOutAt).toISOString(),
        reason: decision.reason,
      });
      if (outcome.kind !== 'corrected') {
        return { ok: false, reason: outcome.kind };
      }
      const [entry] = await entriesOf(actor, [outcome.after]);

      return { ok: true, entry };
    },

    async onSiteCounts(actor): Promise<OnSiteTotals> {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'attendance:read', { assignedToClass: scope === null ? undefined : true });
      const seeContact = can(actor, 'people:read_contact');
      const today = toLocalDate(clock(), await campZone(orgs, actor));
      if (scope === null) {
        const counts = await attendance.onSiteCounts(actor.userId, actor.orgId, today, STAFF_ROLES);

        return { ...counts, minors: seeContact ? counts.minors : null };
      }
      // A teacher counts only its own campers' visits: few enough to read.
      const records = inScope(scope, await attendance.onSite(actor.userId, actor.orgId));
      const persons = await people.getMany(actor.userId, actor.orgId, [...new Set(records.map(r => r.personId))]);

      return {
        total: persons.length,
        staff: persons.filter(p => p.roles.some(role => (STAFF_ROLES as readonly string[]).includes(role))).length,
        minors: seeContact ? persons.filter(p => isMinor(p, today)).length : null,
      };
    },

    async visitorDays(actor, window): Promise<VisitorDays> {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'attendance:read', { assignedToClass: scope === null ? undefined : true });
      const seeContact = can(actor, 'people:read_contact');
      const timeZone = await campZone(orgs, actor);
      const today = toLocalDate(clock(), timeZone);
      if (scope === null) {
        const rows = await attendance.visitorsByDay(actor.userId, actor.orgId, {
          ...localDaysWindow(window.from, window.to, timeZone),
          timeZone,
          today,
        });

        return { days: rows.map(row => ({ ...row, minors: seeContact ? row.minors : null })), complete: true };
      }
      const records = await recordsFor(actor, window, timeZone);
      const visits = inScope(scope, records);
      const persons = await people.getMany(actor.userId, actor.orgId, [...new Set(visits.map(r => r.personId))]);
      const minorIds = new Set(persons.filter(p => isMinor(p, today)).map(p => p.id));
      const byDay = new Map<LocalDate, Set<string>>();
      for (const visit of visits) {
        const day = toLocalDate(new Date(visit.checkedInAt), timeZone);
        byDay.set(day, (byDay.get(day) ?? new Set<string>()).add(visit.personId));
      }

      return {
        days: [...byDay.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, ids]) => ({
            date,
            count: ids.size,
            minors: seeContact ? [...ids].filter(id => minorIds.has(id)).length : null,
          })),
        complete: records.length < MAX_LOG_ROWS,
      };
    },

    // One load: the open visits are read once, for the list and for each person's on-site flag.
    onSite(actor) {
      return withReadScope(() => onSiteEntries(actor));
    },

    onSitePage(actor, query) {
      return withReadScope(() => onSitePageOf(actor, query));
    },

    async log(actor, filter) {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'attendance:read', { assignedToClass: scope === null ? undefined : true });
      const records = inScope(scope, await recordsFor(actor, filter, await campZone(orgs, actor)));

      return entriesOf(actor, records);
    },

    async filterChoices(actor) {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'attendance:read', { assignedToClass: scope === null ? undefined : true });
      const options = await attendance.filterOptions(actor.userId, actor.orgId);
      if (scope !== null) {
        // A teacher chooses only from the sessions and classes it teaches. The staff list is empty: it would name staff who
        // checked in people outside those classes, and a teacher has no use for it.
        return {
          sessions: options.sessions.filter(s => scope.teaching.sessionIds.has(s.id)),
          classes: options.classes.filter(c => scope.teaching.seriesIds.has(c.id)),
          staff: [],
        };
      }
      const members = await orgs.listMembers(actor.userId, actor.orgId);

      return { ...options, staff: members.map(m => ({ id: m.id, name: m.name })) };
    },

    async history(actor, personId) {
      const scope = await instructorScopeOf(classes, actor);
      assertAllowed(actor, 'attendance:read', { assignedToClass: assignedTo(scope, personId) });
      const orgId = actor.orgId;
      if (!(await people.get(actor.userId, orgId, personId))) {
        throw notFound('Person not found');
      }
      const records = inScope(
        scope,
        await attendance.log(actor.userId, orgId, { from: EARLIEST, to: LATEST, personId }),
      );

      return entriesOf(actor, records);
    },

    async exportCsv(actor, request) {
      // Reading the log and exporting it are both needed: the export is for the people who may read the log, and only staff may take a file.
      assertAllowed(actor, 'attendance:read');
      assertAllowed(actor, 'attendance:export');
      const fields = orderFields(request.fields);
      if (fields.length === 0) {
        throw badRequest('Choose at least one field to download.');
      }
      const records = await recordsFor(actor, request.filter, await campZone(orgs, actor));
      if (records.length >= MAX_LOG_ROWS) {
        throw badRequest('That is too many visits to export at once. Choose a shorter date range.');
      }
      // Names the actor may not see are already blanked by entriesOf, so the CSV never carries a name the page would hide.
      const entries = await entriesOf(actor, records);
      // Every row names the camp zone its times are written in, in the last column, so each row stands on its own.
      const zone = request.display.timeZone;
      const rows = entries.map(entry => [...fields.map(field => csvFieldValue(entry, field, request.display)), zone]);

      return encodeCsv([[...fields.map(field => ATTENDANCE_FIELD_LABELS[field]), CAMP_TIME_ZONE_HEADER], ...rows]);
    },

    closeCamperVisitsEverywhere(now) {
      return closeCamperVisitsEverywhere(attendance, now);
    },
  };
}
