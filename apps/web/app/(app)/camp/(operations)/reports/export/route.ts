import { staffReportDownload } from '@/components/views/reports';

/** GET a staff report as CSV: `report` is enrolment, attendance or capacity (attendance also takes from and to). Staff only; the service checks permission. */
export async function GET(request: Request): Promise<Response> {
  return staffReportDownload(request.url);
}
