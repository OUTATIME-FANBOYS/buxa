import type { Metadata } from 'next';
import { BookingsScreen } from '@/components/views/scheduling';

export const metadata: Metadata = { title: 'Bookings' };

/** Bookings and the conflict report for a range of days (`?from=&to=`). The screen checks scheduling:read; viewers see nothing. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { from, to } = await searchParams;

  return (
    <BookingsScreen from={typeof from === 'string' ? from : undefined} to={typeof to === 'string' ? to : undefined} />
  );
}
