import { isMinor, toLocalDate, type CampRole, type LocalDate } from '@buxa/domain';
import type { DayVisitors, OnSiteCounts, VisitorWindow } from './AttendanceRepository';
import type { Actor } from '@buxa/domain';
import { PersonNotFoundError } from '../people/PeopleRepository';
import { compareText, instant, newId, type InMemoryDatabase, type StoredCheckIn } from '../people/InMemoryDatabase';
import {
  AlreadyCheckedInError,
  MAX_LOG_ROWS,
  NotOnSiteError,
  type AttendanceFilterOptions,
  type AttendanceQuery,
  type AttendanceRepository,
  type AutoCheckOut,
  type CamperCamp,
  type CheckInRecord,
  type NewCheckIn,
  type NewCheckOut,
  type NewVisitCorrection,
  type OpenCamperVisit,
  type VisitCorrectionOutcome,
} from './AttendanceRepository';
import { AUTO_CHECK_OUT_NOTE, settle } from '@buxa/domain';
import { LOG_ROLE_FILTERS } from '@buxa/shared';

const toRecord = (v: StoredCheckIn): CheckInRecord => ({
  id: v.id,
  personId: v.personId,
  checkedInAt: v.checkedInAt,
  checkedInBy: v.checkedInBy,
  method: v.method,
  checkedOutAt: v.checkedOutAt,
  checkedOutBy: v.checkedOutBy,
  collectedByPersonId: v.collectedByPersonId,
  overrideReason: v.overrideReason,
  note: v.note,
  sessionId: v.sessionId,
  sessionUnassigned: v.sessionUnassigned,
  // The in-memory store keeps no session or class names (classes and series live in Postgres), so these read as none.
  sessionName: null,
  classId: null,
  className: null,
});

/**
 * In-memory adapter for check-ins: one open visit per person, the same errors, audit entries and ordering as Postgres. `camps` lists
 * the camps (with a member and the zone) that the scheduled check-out may visit; the store supplies it.
 */
export class InMemoryAttendanceRepository implements AttendanceRepository {
  constructor(
    private readonly db: InMemoryDatabase,
    private readonly camps: () => CamperCamp[] = () => [],
  ) {}

  openFor(userId: string, orgId: string, personId: string): Promise<CheckInRecord | null> {
    return settle(() => {
      const visit = this.openVisit(orgId, personId);

      return visit ? toRecord(visit) : null;
    });
  }

  onSite(userId: string, orgId: string, personIds?: readonly string[]): Promise<CheckInRecord[]> {
    return settle(() => {
      const wanted = personIds === undefined ? undefined : new Set(personIds);

      return [...this.db.checkIns.values()]
        .filter(v => v.orgId === orgId && v.checkedOutAt === null && (wanted === undefined || wanted.has(v.personId)))
        .sort((a, b) => compareText(a.checkedInAt, b.checkedInAt) || compareText(a.id, b.id))
        .map(toRecord);
    });
  }

  visitorsByDay(userId: string, orgId: string, window: VisitorWindow): Promise<DayVisitors[]> {
    return settle(() => {
      const byDay = new Map<string, Set<string>>();
      for (const v of this.db.checkIns.values()) {
        const at = v.checkedInAt;
        if (v.orgId !== orgId || at < instant(window.from) || at > instant(window.to)) {
          continue;
        }
        const day = toLocalDate(new Date(at), window.timeZone);
        byDay.set(day, (byDay.get(day) ?? new Set<string>()).add(v.personId));
      }

      return [...byDay.entries()]
        .sort(([a], [b]) => compareText(a, b))
        .map(([date, ids]) => ({
          date,
          count: ids.size,
          minors: [...ids].filter(id => this.minor(id, window.today)).length,
        }));
    });
  }

  onSiteCounts(
    userId: string,
    orgId: string,
    today: LocalDate,
    staffRoles: readonly CampRole[],
  ): Promise<OnSiteCounts> {
    return settle(() => {
      const ids = [...this.db.checkIns.values()]
        .filter(v => v.orgId === orgId && v.checkedOutAt === null)
        .map(v => v.personId);

      return {
        total: ids.length,
        minors: ids.filter(id => this.minor(id, today)).length,
        staff: ids.filter(id => this.db.people.get(id)?.roles.some(role => staffRoles.includes(role))).length,
      };
    });
  }

  private minor(personId: string, today: LocalDate): boolean {
    const person = this.db.people.get(personId);

    return person !== undefined && isMinor(person, today);
  }

  checkIn(actor: Actor, input: NewCheckIn): Promise<CheckInRecord> {
    return settle(() => {
      if (!this.db.inOrg(this.db.people, actor.orgId, input.personId)) {
        throw new PersonNotFoundError();
      }
      if (this.openVisit(actor.orgId, input.personId)) {
        throw new AlreadyCheckedInError();
      }
      const visit: StoredCheckIn = {
        id: newId(),
        orgId: actor.orgId,
        personId: input.personId,
        checkedInAt: instant(input.at),
        checkedInBy: actor.userId,
        method: input.method,
        checkedOutAt: null,
        checkedOutBy: null,
        collectedByPersonId: null,
        overrideReason: input.overrideReason,
        note: input.note,
        sessionId: input.sessionId,
        sessionUnassigned: input.sessionUnassigned,
      };
      this.db.checkIns.set(visit.id, visit);
      this.db.record(actor, 'attendance.check_in', 'check_in', visit.id, {
        personId: input.personId,
        method: input.method,
        sessionId: input.sessionId,
        sessionUnassigned: input.sessionUnassigned,
      });
      if (input.overrideReason !== null) {
        this.db.record(actor, 'attendance.override', 'check_in', visit.id, {
          personId: input.personId,
          phase: 'check_in',
          reason: input.overrideReason,
        });
      }

      return toRecord(visit);
    });
  }

  checkOut(actor: Actor, input: NewCheckOut): Promise<CheckInRecord> {
    return settle(() => {
      const visit = this.openVisit(actor.orgId, input.personId);
      if (!visit) {
        throw new NotOnSiteError();
      }
      if (
        input.collectedByPersonId !== null &&
        !this.db.inOrg(this.db.people, actor.orgId, input.collectedByPersonId)
      ) {
        throw new PersonNotFoundError();
      }
      const at = instant(input.at);
      if (at < visit.checkedInAt) {
        throw new Error('check-out is before check-in');
      }
      visit.checkedOutAt = at;
      visit.checkedOutBy = actor.userId;
      visit.collectedByPersonId = input.collectedByPersonId;
      visit.overrideReason = input.overrideReason ?? visit.overrideReason;
      visit.note = input.note ?? visit.note;
      this.db.record(actor, 'attendance.check_out', 'check_in', visit.id, {
        personId: input.personId,
        collectedByPersonId: input.collectedByPersonId,
      });
      if (input.overrideReason !== null) {
        this.db.record(actor, 'attendance.override', 'check_in', visit.id, {
          personId: input.personId,
          phase: 'check_out',
          reason: input.overrideReason,
        });
      }

      return toRecord(visit);
    });
  }

  correctVisit(actor: Actor, input: NewVisitCorrection): Promise<VisitCorrectionOutcome> {
    return settle((): VisitCorrectionOutcome => {
      const stored = this.db.checkIns.get(input.visitId);
      if (!stored || stored.orgId !== actor.orgId) {
        return { kind: 'not_found' };
      }
      const before = toRecord(stored);
      if (stored.checkedOutAt === null) {
        return { kind: 'still_open' };
      }
      const previousCheckedOutAt = stored.checkedOutAt;
      stored.checkedInAt = instant(input.checkedInAt);
      stored.checkedOutAt = instant(input.checkedOutAt);
      this.db.record(actor, 'attendance.correct', 'check_in', stored.id, {
        personId: stored.personId,
        previousCheckedInAt: before.checkedInAt,
        previousCheckedOutAt,
        checkedInAt: stored.checkedInAt,
        checkedOutAt: stored.checkedOutAt,
        reason: input.reason,
      });

      return { kind: 'corrected', before, after: toRecord(stored) };
    });
  }

  log(userId: string, orgId: string, query: AttendanceQuery): Promise<CheckInRecord[]> {
    return settle(() => {
      const from = instant(query.from);
      const to = instant(query.to);
      const roleKeys = query.role === undefined ? undefined : LOG_ROLE_FILTERS[query.role].roles;

      return [...this.db.checkIns.values()]
        .filter(
          v =>
            v.orgId === orgId &&
            v.checkedInAt >= from &&
            v.checkedInAt < to &&
            (query.personId === undefined || v.personId === query.personId) &&
            (query.sessionId === undefined || v.sessionId === query.sessionId) &&
            (query.method === undefined || v.method === query.method) &&
            (query.checkedInBy === undefined || v.checkedInBy === query.checkedInBy) &&
            (query.onSiteOnly !== true || v.checkedOutAt === null) &&
            (query.checkedOutOnly !== true || v.checkedOutAt !== null) &&
            (roleKeys === undefined || (this.db.people.get(v.personId)?.roles ?? []).some(r => roleKeys.includes(r))),
        )
        .sort((a, b) => compareText(b.checkedInAt, a.checkedInAt) || compareText(b.id, a.id))
        .slice(0, MAX_LOG_ROWS)
        .map(toRecord);
    });
  }

  /** The in-memory store keeps no sessions or classes, so there is nothing to offer. */
  filterOptions(): Promise<AttendanceFilterOptions> {
    return Promise.resolve({ sessions: [], classes: [] });
  }

  campsWithOpenCamperVisits(): Promise<CamperCamp[]> {
    return settle(() => this.camps().filter(camp => this.openCamperVisitRows(camp.orgId).length > 0));
  }

  openCamperVisits(userId: string, orgId: string): Promise<OpenCamperVisit[]> {
    return settle(() =>
      this.openCamperVisitRows(orgId).map(v => ({ id: v.id, personId: v.personId, checkedInAt: v.checkedInAt })),
    );
  }

  /** Like Postgres: a visit closed since it was read is skipped; each closed visit is audited with no user. The notice is not modelled. */
  closeAutomatically(userId: string, orgId: string, closures: readonly AutoCheckOut[]): Promise<number> {
    return settle(() => {
      let closed = 0;
      for (const closure of closures) {
        const visit = this.db.checkIns.get(closure.visitId);
        if (!visit || visit.orgId !== orgId || visit.checkedOutAt !== null) {
          continue;
        }
        visit.checkedOutAt = instant(closure.checkedOutAt);
        visit.note = visit.note ? `${AUTO_CHECK_OUT_NOTE}. ${visit.note}`.slice(0, 500) : AUTO_CHECK_OUT_NOTE;
        this.db.record({ userId: null, orgId }, 'attendance.auto_check_out', 'check_in', visit.id, {
          personId: visit.personId,
          checkedInAt: visit.checkedInAt,
          checkedOutAt: visit.checkedOutAt,
          automatic: true,
        });
        closed += 1;
      }

      return closed;
    });
  }

  private openVisit(orgId: string, personId: string): StoredCheckIn | undefined {
    return [...this.db.checkIns.values()].find(
      v => v.orgId === orgId && v.personId === personId && v.checkedOutAt === null,
    );
  }

  /** Open visits of campers in the camp, oldest first. A camper is a person whose stored roles include `camper`. */
  private openCamperVisitRows(orgId: string): StoredCheckIn[] {
    return [...this.db.checkIns.values()]
      .filter(v => v.orgId === orgId && v.checkedOutAt === null)
      .filter(v => this.db.people.get(v.personId)?.roles.includes('camper') === true)
      .sort((a, b) => compareText(a.checkedInAt, b.checkedInAt) || compareText(a.id, b.id));
  }
}
