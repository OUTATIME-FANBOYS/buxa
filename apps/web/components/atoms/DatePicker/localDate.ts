import { toCalendarDate, type DateValue } from '@internationalized/date';

/*
 * The boundary between the DatePicker atom and the server. The server's contracts (libs/contracts, LocalDateSchema)
 * take a YYYY-MM-DD string, so a form converts with these two functions and never hands a CalendarDate to an action.
 */

/** The YYYY-MM-DD string for a picked date, or '' when nothing is picked (what an empty native date field submitted). */
export function formatLocalDate(value: DateValue | null | undefined): string {
  return value ? toCalendarDate(value).toString() : '';
}
