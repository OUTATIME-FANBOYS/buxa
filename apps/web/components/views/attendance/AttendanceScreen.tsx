import { notFound } from 'next/navigation';
import { authorize, toLocalDate } from '@buxa/domain';
import { Empty } from '@/components/components';
import { PageHeader } from '@/components/components';
import { loadFilterChoices, loadLogEntries, loadPeopleOptions } from '@buxa/server/composers/index.server';
import { Notice } from '@/components/components';
import { AttendanceCsvDownload, DailySummaryTable, LogFilterBar } from '@/components/components/attendance';
import { LogTable } from '@/components/components/attendance';
import { campActor, campClock } from '@buxa/server/composers/index.server';
import { campDays, dailySummary, parseLogFilter } from '@buxa/shared';
import { HELP_LINK_LABEL, helpLink } from '@buxa/shared';
import { Button } from '@/components/atoms';

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

/** The URL parameters the log's filters use (the same names parseLogFilter reads). */
const FILTER_PARAMS = [
  'from',
  'to',
  'personId',
  'sessionId',
  'classId',
  'method',
  'checkedInBy',
  'status',
  'role',
] as const;

/** The attendance log for the chosen camp days (default: today, camp time), with an optional person and the CSV download. */
export async function AttendanceScreen({ searchParams }: { searchParams: SearchParams }) {
  const actor = await campActor();
  if (!actor) {
    notFound();
  }
  if (!authorize(actor, 'attendance:read').allow) {
    return (
      <div className="page">
        <PageHeader title="Attendance" />
        <Empty icon="list" title="You cannot see the attendance log" body="Ask a staff member." />
      </div>
    );
  }
  const { timeZone, viewerZone, clockFormat } = await campClock(actor);
  const parsed = parseLogFilter(searchParams, toLocalDate(new Date(), timeZone));
  const [people, entries, choices] = await Promise.all([
    loadPeopleOptions(actor),
    parsed.ok ? loadLogEntries(actor, parsed.filter) : Promise.resolve([]),
    loadFilterChoices(actor),
  ]);
  const canExport = authorize(actor, 'attendance:export').allow;
  const canCorrect = authorize(actor, 'attendance:override').allow;
  // The applied filters are read from the address as typed, so the bar's chips match the URL exactly.
  const values = Object.fromEntries(FILTER_PARAMS.map(name => [name, readValue(searchParams, name)]));

  return (
    <div className="page">
      <PageHeader
        title="Attendance"
        subtitle="Who came in and out. The days are camp days."
        actions={
          <Button size="sm" href={helpLink('exports')}>
            {HELP_LINK_LABEL}
          </Button>
        }
      />
      {viewerZone !== timeZone && <p className="muted">Times are shown in your time zone ({viewerZone}).</p>}
      <div className="log-toolbar">
        <LogFilterBar values={values} people={people} choices={choices} />
        {parsed.ok && canExport && <AttendanceCsvDownload filter={parsed.filter} />}
      </div>
      {!parsed.ok && <Notice tone="crit" title="Check the dates" body={parsed.message} />}
      {parsed.ok && entries.length === 0 && (
        <Empty icon="list" title="No visits for these days" body="Try a wider range, or another person." />
      )}
      {parsed.ok && entries.length > 0 && (
        <DailySummaryTable
          summary={dailySummary(entries, people, campDays(parsed.filter.from, parsed.filter.to), timeZone)}
        />
      )}
      {parsed.ok && entries.length > 0 && (
        <LogTable entries={entries} timeZone={viewerZone} clockFormat={clockFormat} canCorrect={canCorrect} />
      )}
    </div>
  );
}

const readValue = (params: SearchParams, name: string): string => {
  const value = params[name];

  return typeof value === 'string' ? value : '';
};
