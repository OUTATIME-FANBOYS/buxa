import 'server-only';
import { toLocalDate } from '@buxa/domain';
import { getRuntime } from '../../shared/runtime';
import { isHttpError } from '../../shared/http/errors';
import { campActor, campClock } from './campActor';
import { parseExportFields, parseLogFilter } from '@buxa/shared';
import { attendanceFileName } from '@buxa/shared';
import { BYTE_ORDER_MARK, csvHeaders, plainText as text } from '@buxa/shared';

/**
 * The CSV download for the attendance log. The filter and the chosen columns come from the query string, and the same rules the page
 * uses apply to both. Permission is the service's: it needs attendance:read and attendance:export and answers 403 otherwise. Times
 * are written in the camp's zone with its UTC offset, and every row names that zone in a "Camp time zone" column; the file name
 * carries it too. A byte-order mark is written first so spreadsheet programs read accented names correctly.
 */
export async function attendanceExportResponse(url: string): Promise<Response> {
  const actor = await campActor();
  if (!actor) {
    return text('Choose a camp first.', 404);
  }
  const { timeZone, clockFormat } = await campClock(actor);
  const params = Object.fromEntries(new URL(url).searchParams);
  const query = parseLogFilter(params, toLocalDate(new Date(), timeZone));
  if (!query.ok) {
    return text(query.message, 400);
  }
  const fields = parseExportFields(params.fields ?? null);
  if (!fields.ok) {
    return text(fields.message, 400);
  }
  try {
    const csv = await getRuntime().services.attendance.exportCsv(actor, {
      filter: query.filter,
      fields: fields.fields,
      display: { timeZone, clockFormat },
    });
    await getRuntime().services.accessLog.record(actor, { action: 'export', subject: 'attendance_csv', ids: [] });

    return new Response(`${BYTE_ORDER_MARK}${csv}`, {
      status: 200,
      headers: csvHeaders(attendanceFileName(query.filter, timeZone)),
    });
  } catch (error) {
    if (isHttpError(error)) {
      return text(error.message, error.statusCode);
    }
    throw error;
  }
}
