import 'server-only';
import { toLocalDate } from '@buxa/domain';
import { BYTE_ORDER_MARK, csvHeaders, parseLogFilter, plainText as text } from '@buxa/shared';
import { getRuntime } from '../../shared/runtime';
import { isHttpError } from '../../shared/http/errors';
import { createStaffReports, type ReportResult } from '../../reports/StaffReports';
import { classAttendanceReport } from '../../reports/PgClassAttendance';
import { campActor, campClock } from '../attendance/campActor';

/**
 * The CSV download for a staff report. `report` names one: enrolment, attendance, capacity or class-attendance. Both attendance reports
 * take the log's date range (from, to: camp-local days). Permission is the report's: a viewer or an instructor is answered 403 by the service.
 */
export async function staffReportResponse(url: string): Promise<Response> {
  const actor = await campActor();
  if (!actor) {
    return text('Choose a camp first.', 404);
  }
  const params = Object.fromEntries(new URL(url).searchParams);
  const { timeZone } = await campClock(actor);
  const services = getRuntime().services;
  const reports = createStaffReports({
    classes: services.classes,
    attendance: services.attendance,
    timeZoneOf: async who => (await services.orgs.getCamp(who)).timezone,
  });

  try {
    let result: ReportResult<unknown>;
    let fileName: string;
    switch (params.report) {
      case 'enrolment':
        result = await reports.enrolmentBySession(actor);
        fileName = 'staff-enrolment-by-session.csv';
        break;
      case 'capacity':
        result = await reports.capacityByClass(actor);
        fileName = 'staff-capacity-by-class.csv';
        break;
      case 'attendance':
      case 'class-attendance': {
        const query = parseLogFilter(params, toLocalDate(new Date(), timeZone));
        if (!query.ok) {
          return text(query.message, 400);
        }
        const byClass = params.report === 'class-attendance';
        result = byClass
          ? await classAttendanceReport(getRuntime().pool, actor, query.filter)
          : await reports.attendanceByDay(actor, query.filter);
        fileName = `staff-${byClass ? 'class-attendance' : 'attendance-by-day'}-${query.filter.from}-to-${query.filter.to}.csv`;
        break;
      }
      default:
        return text('Choose a report from the list.', 400);
    }

    const subject = `report_${params.report.replaceAll('-', '_')}_csv`;
    await services.accessLog.record(actor, { action: 'export', subject, ids: [] });

    return new Response(`${BYTE_ORDER_MARK}${result.csv}`, { status: 200, headers: csvHeaders(fileName) });
  } catch (error) {
    if (isHttpError(error)) {
      return text(error.message, error.statusCode);
    }
    throw error;
  }
}
