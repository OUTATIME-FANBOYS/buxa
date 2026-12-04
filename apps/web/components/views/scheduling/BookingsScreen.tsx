import { notFound } from 'next/navigation';
import { can, toLocalDate } from '@buxa/domain';
import {
  campClock,
  campContext,
  loadBookings,
  loadConflictReport,
  loadPersonOptions,
  loadPools,
} from '@buxa/server/composers/index.server';
import { PageHeaderRow } from '@/components/components';
import { BookingForm, BookingsTable, ConflictReport } from '@/components/components/scheduling';
import { Button, DatePicker } from '@/components/atoms';
import { dayRange, dayRangeInstants } from './bookingRange';
import { toBookingRows, toBookingSpans, type BookingNames } from './bookingRows';
import { toConflictItems } from './conflictRows';

/**
 * Bookings and the conflict report for a range of camp days (from the address; the default is today and the six days after). Staff
 * book here; viewers cannot see the page. The form's clash preview and the server's decision use the same bookings.
 */
export async function BookingsScreen({ from, to }: { from?: string; to?: string }) {
  const { actor } = await campContext();
  if (!can(actor, 'scheduling:read')) {
    notFound();
  }
  const { timeZone, clockFormat } = await campClock(actor);
  const range = dayRange({ from, to }, toLocalDate(new Date(), timeZone));
  const instants = dayRangeInstants(range, timeZone);
  const [pools, people, bookings, report] = await Promise.all([
    loadPools(actor),
    loadPersonOptions(actor),
    loadBookings(actor, instants),
    loadConflictReport(actor, instants),
  ]);
  const names: BookingNames = {
    poolName: new Map(pools.map(pool => [pool.id, pool.name])),
    personName: new Map(people.map(person => [person.id, person.name])),
  };
  const spans = toBookingSpans(bookings, names, timeZone, clockFormat);
  const { byResource, byStaff } = toConflictItems(report, spans, names, timeZone, clockFormat);

  return (
    <div className="page">
      <PageHeaderRow
        title="Bookings"
        subtitle="Book units of a resource for a time. Clashes show before you save."
        controls={
          <form method="get" className="booking-range" aria-label="Dates shown">
            <DatePicker label="From" name="from" defaultValue={range.from} />
            <DatePicker label="To" name="to" defaultValue={range.to} />
            <Button type="submit" variant="secondary" icon="search">
              Show dates
            </Button>
          </form>
        }
      />
      {can(actor, 'scheduling:book') && (
        <section aria-labelledby="book-heading">
          <h2 id="book-heading">Book</h2>
          <BookingForm
            pools={pools.map(pool => ({ id: pool.id, name: pool.name, units: pool.units }))}
            people={people}
            spans={spans}
            timeZone={timeZone}
            clockFormat={clockFormat}
          />
        </section>
      )}
      <section aria-labelledby="bookings-heading">
        <h2 id="bookings-heading">Bookings</h2>
        <BookingsTable rows={toBookingRows(bookings, names, timeZone, clockFormat)} />
      </section>
      <section aria-labelledby="clashes-heading">
        <h2 id="clashes-heading">Clashes</h2>
        <ConflictReport byResource={byResource} byStaff={byStaff} rangeLabel={`from ${range.from} to ${range.to}`} />
      </section>
    </div>
  );
}
