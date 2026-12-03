import type { PersonSummary } from '@buxa/contracts';
import { LOG_ROLE_FILTERS } from '@buxa/shared';
import {
  attendanceDisplayName,
  classAfterSessionChange,
  classesOfSession,
  METHOD_LABEL,
  type LogFilterChoices,
} from '@buxa/shared';
import type { FilterKind, FilterValues } from '@/components/components/shared/filters';

/**
 * The attendance log's filter kinds, in menu order. The URL parameters are the ones the log already uses (parseLogFilter), so the
 * address, the server and the CSV export read the same names. Choosing a session drops a class from another session.
 */
export function logFilterKinds(people: readonly PersonSummary[], choices: LogFilterChoices): FilterKind[] {
  return [
    {
      type: 'choice',
      param: 'sessionId',
      label: 'Session',
      options: () => choices.sessions.map(session => ({ value: session.id, label: session.name })),
      adjust: values => {
        const next = {
          ...values,
          classId: classAfterSessionChange(values.classId ?? '', choices.classes, values.sessionId ?? ''),
        };
        const session = choices.sessions.find(s => s.id === values.sessionId);

        return withDates(next, session?.startsOn, session?.endsOn);
      },
    },
    {
      type: 'choice',
      param: 'classId',
      label: 'Class',
      options: values =>
        classesOfSession(choices.classes, values.sessionId ?? '').map(cls => ({ value: cls.id, label: cls.name })),
    },
    {
      type: 'choice',
      param: 'personId',
      label: 'Person',
      options: () => people.map(person => ({ value: person.id, label: attendanceDisplayName(person) })),
    },
    {
      type: 'choice',
      param: 'role',
      label: 'Role',
      options: () => Object.entries(LOG_ROLE_FILTERS).map(([value, { label }]) => ({ value, label })),
    },
    {
      type: 'choice',
      param: 'method',
      label: 'Method',
      options: () => [
        { value: 'qr', label: METHOD_LABEL.qr },
        { value: 'manual', label: METHOD_LABEL.manual },
      ],
    },
    {
      type: 'choice',
      param: 'checkedInBy',
      label: 'Checked in by',
      options: () => choices.staff.map(member => ({ value: member.id, label: member.name })),
    },
    {
      type: 'choice',
      param: 'status',
      label: 'Status',
      options: () => [
        { value: 'on_site', label: 'Still on site' },
        { value: 'checked_out', label: 'Checked out' },
      ],
    },
    { type: 'range', label: 'Date range', fromParam: 'from', toParam: 'to' },
  ];
}

/** Fills the Date range with a session's or class's own dates. Nothing changes when the choice has no dates (or is cleared). */
function withDates(
  values: FilterValues,
  startsOn: string | null | undefined,
  endsOn: string | null | undefined,
): FilterValues {
  return startsOn && endsOn ? { ...values, from: startsOn, to: endsOn } : values;
}
