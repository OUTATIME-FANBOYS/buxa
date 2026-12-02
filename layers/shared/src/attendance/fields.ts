import type { AttendanceEntry, AttendanceField } from '@buxa/contracts';
import type { ClockFormat } from '@buxa/domain';
import { formatCampDateTime, formatCampIsoWithOffset } from '../time';
import { METHOD_LABEL } from './labels';

/** The last CSV column: the zone the times in the file are written in. */
export const CAMP_TIME_ZONE_HEADER = 'Camp time zone';

/** The camp's zone and the signed-in person's clock: the same display for the table and the CSV. */
export interface FieldDisplay {
  timeZone: string;
  clockFormat: ClockFormat;
}

/**
 * What one field shows for one visit: its text, or null when there is nothing to show (the table draws a dash, the CSV an empty
 * cell). Times are camp time. An open visit reads "On site" in the Out column.
 */
export function attendanceFieldValue(
  entry: AttendanceEntry,
  field: AttendanceField,
  display: FieldDisplay,
): string | null {
  switch (field) {
    case 'person':
      return entry.personName;
    case 'session':
      return entry.sessionName;
    case 'class':
      return entry.className;
    case 'in':
      return formatCampDateTime(entry.checkedInAt, display.timeZone, display.clockFormat);
    case 'out':
      return entry.checkedOutAt === null
        ? 'On site'
        : formatCampDateTime(entry.checkedOutAt, display.timeZone, display.clockFormat);
    case 'checkedInBy':
      return entry.checkedInByName;
    case 'checkedOutBy':
      return entry.checkedOutByName;
    case 'collectedBy':
      return entry.collectedByName;
    case 'method':
      return METHOD_LABEL[entry.method];
    case 'overrideReason':
      return entry.overrideReason;
  }
}

/**
 * What one field writes to the CSV. Times are not the table's "13 Nov, 09:12": they are ISO 8601 with the camp zone's offset
 * ("2027-07-05T11:30:00-07:00"), so a spreadsheet or another program reads the instant without guessing its zone. Every other
 * field is written as the table shows it.
 */
export function csvFieldValue(entry: AttendanceEntry, field: AttendanceField, display: FieldDisplay): string | null {
  switch (field) {
    case 'in':
      return formatCampIsoWithOffset(entry.checkedInAt, display.timeZone);
    case 'out':
      return entry.checkedOutAt === null ? 'On site' : formatCampIsoWithOffset(entry.checkedOutAt, display.timeZone);
    default:
      return attendanceFieldValue(entry, field, display);
  }
}
