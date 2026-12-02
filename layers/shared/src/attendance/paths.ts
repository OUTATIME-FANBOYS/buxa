import { DEFAULT_ATTENDANCE_FIELDS, type AttendanceField, type AttendanceFilter } from '@buxa/contracts';
import { ROUTES } from '../config/routes';

/** The filter's optional parts, by their URL names. Only the ones that are set are written. */
const optionalParts = (filter: AttendanceFilter): [string, string | undefined][] => [
  ['personId', filter.personId],
  ['sessionId', filter.sessionId],
  ['classId', filter.classId],
  ['method', filter.method],
  ['checkedInBy', filter.checkedInBy],
  ['status', filter.status],
];

/**
 * The CSV export address for a filter and the columns to include, built from ROUTES so the address is defined once. The columns are
 * written as one comma-separated `fields` parameter, in the order given.
 */
export const attendanceExportPath = (
  filter: AttendanceFilter,
  fields: readonly AttendanceField[] = DEFAULT_ATTENDANCE_FIELDS,
): string => {
  const query = new URLSearchParams({ from: filter.from, to: filter.to });
  for (const [name, value] of optionalParts(filter)) {
    if (value) {
      query.set(name, value);
    }
  }
  query.set('fields', fields.join(','));

  return `${ROUTES.attendance}/export?${query.toString()}`;
};

/**
 * The download's file name, with the camp zone in it: "attendance-2027-07-05-to-2027-07-05-America-Los_Angeles.csv". The dates passed
 * the filter schema and the zone is reduced to letters, digits, underscores and dashes, so the name is safe to put in a header.
 */
export const attendanceFileName = (filter: AttendanceFilter, timeZone: string): string => {
  const zone = timeZone.replace(/[^A-Za-z0-9_-]+/g, '-');

  return `attendance-${filter.from}-to-${filter.to}-${zone}.csv`;
};
