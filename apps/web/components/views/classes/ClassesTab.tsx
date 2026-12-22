import type { Series, Session } from '@buxa/contracts';
import { can, type Actor } from '@buxa/domain';
import { Empty, Notice } from '@/components/components';
import {
  campClock,
  loadActiveHolds,
  loadEnrolments,
  loadPeopleWithRole,
  loadSeriesDays,
} from '@buxa/server/composers/index.server';
import { FORBIDDEN_ENROLMENTS, FORBIDDEN_READ } from '@buxa/shared';
import {
  ClassesTable,
  SeriesDaysPanel,
  SessionSummary,
  EnrolmentsPanel,
  type EnrolmentFilter,
} from '@/components/components/classes';
import { NewClassButton } from '@/components/components/classes/forms';

/**
 * The Classes tab of a session: its date range and its class series, one row each, and a chosen series' details, days, holds,
 * waitlist and enrolments. Enrolments, holds and places are kept per series, so the chosen series is reached through its anchor
 * day (`?class=`). A teacher sees only its own series (the list is scoped on the server). Viewers see the schedule and names, with
 * no buttons to change anything.
 */
export async function ClassesTab({
  actor,
  session,
  series,
  canManage,
  instructorChoices,
  selectedId,
  daysId,
  filter,
}: {
  actor: Actor;
  session: Session;
  series: Series[];
  canManage: boolean;
  instructorChoices: { id: string; name: string }[];
  /** The series' anchor day chosen with `?class=`, already checked to be a UUID. */
  selectedId: string | null;
  /** The series whose days are open, chosen with `?days=`, already checked to be a UUID. */
  daysId: string | null;
  /** The enrolments panel's filter, from `?filter=`. */
  filter: EnrolmentFilter;
}) {
  // A teacher sees only its own series, so each listed series is one it teaches.
  const canEditOwnClass = can(actor, 'events:update_details', { orgId: actor.orgId, assignedToClass: true });
  const { timeZone, clockFormat } = await campClock(actor);
  const selected = series.find(s => s.anchorClassId === selectedId) ?? null;
  const daysSeries = series.find(s => s.id === daysId) ?? null;
  const enrolments = selected ? await loadEnrolments(actor, selected.anchorClassId) : null;
  // Holds and the waitlist are seat work: staff with holds:manage see them (a viewer does not).
  const holds = selected && can(actor, 'holds:manage') ? await loadActiveHolds(actor, selected.anchorClassId) : null;
  const campers = selected && canManage ? await loadPeopleWithRole(actor, 'camper') : null;
  const days = daysSeries ? await loadSeriesDays(actor, daysSeries.id) : null;
  const flaggedCount = series.filter(s => s.occurrenceCount > 0 && s.activeOccurrenceCount === 0).length;

  return (
    <>
      {series.length > 0 && <SessionSummary session={session} series={series} />}

      <section aria-label="Classes" className="stack">
        {flaggedCount > 0 && (
          <Notice
            tone="warn"
            title={`${flaggedCount} ${flaggedCount === 1 ? 'class has' : 'classes have'} every day cancelled`}
            body="They take no places on the calendar or the public page until a day is restored."
          />
        )}
        {series.length === 0 ? (
          <Empty
            icon="calendar"
            title="No classes yet"
            body={
              canManage
                ? 'Add the first class: pick its days, with its times, ages, camp size and location.'
                : 'No classes are scheduled in this session yet.'
            }
            action={
              canManage && (
                <NewClassButton
                  sessionId={session.id}
                  sessionName={session.name}
                  sessionDates={{ startsOn: session.startsOn, endsOn: session.endsOn }}
                  instructors={instructorChoices}
                />
              )
            }
          />
        ) : (
          <ClassesTable
            sessionId={session.id}
            sessionName={session.name}
            sessionDates={{ startsOn: session.startsOn, endsOn: session.endsOn }}
            series={series}
            selectedId={selected?.anchorClassId ?? null}
            daysId={daysSeries?.id ?? null}
            canManage={canManage}
            canEdit={canManage || canEditOwnClass}
            instructors={instructorChoices}
          />
        )}
      </section>

      {daysSeries &&
        (days?.ok ? (
          <SeriesDaysPanel
            sessionId={session.id}
            seriesName={daysSeries.name}
            days={days.value}
            timeZone={timeZone}
            clockFormat={clockFormat}
            canManage={canManage}
          />
        ) : (
          <Empty icon="alert" title="You cannot see these days" body={FORBIDDEN_READ} />
        ))}

      {selected &&
        (enrolments?.ok === false ? (
          <Empty icon="alert" title="You cannot see who is enrolled" body={FORBIDDEN_ENROLMENTS} />
        ) : (
          <EnrolmentsPanel
            sessionId={session.id}
            series={selected}
            enrolments={enrolments?.ok ? enrolments.value : []}
            holds={
              holds?.ok
                ? holds.value.map(h => ({ id: h.id, householdName: h.householdName, expiresAt: h.expiresAt }))
                : null
            }
            filter={filter}
            campers={campers?.ok ? campers.value.map(c => ({ id: c.id, name: c.name })) : []}
            canManage={canManage}
            canOverride={can(actor, 'attendance:override')}
            timeZone={timeZone}
            clockFormat={clockFormat}
          />
        ))}
    </>
  );
}
