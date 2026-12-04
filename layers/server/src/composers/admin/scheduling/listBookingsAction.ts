'use server';

import type { Booking } from '@buxa/contracts';
import { currentActor } from '../people/camp';
import { loadBookings } from './loadScheduling';

/** Bookings in a range (and, optionally, of one pool), for a screen that loads them after the page. The service checks scheduling:read. */
export async function listBookingsAction(query: unknown): Promise<Booking[]> {
  const actor = await currentActor();

  return actor ? loadBookings(actor, query) : [];
}
