import { describe, expect, it } from 'vitest';
import { createCamp, thrown, type Camp } from './support';

const MORNING = '2027-07-10T09:00:00Z';
const NOON = '2027-07-10T12:00:00Z';
const GOOD_IN = '2027-07-10T08:30:00Z';
const GOOD_OUT = '2027-07-10T11:45:00Z';

/** A camp with one adult, Ben. Ben is checked in at 09:00 by staff and checked out at 12:00: a closed visit. */
async function build() {
  const camp: Camp = await createCamp('UTC', MORNING);
  const admin = camp.actor('admin');
  const ben = await camp.people.create(admin, {
    phone: '+1 555 0100',
    givenName: 'Ben',
    familyName: 'Stone',
    roles: ['participant'],
    dateOfBirth: '1990-04-02',
  });
  await camp.memberships.add(admin, { personId: ben.id, plan: 'Summer', startsOn: '2027-07-01', endsOn: '2027-08-31' });
  const staff = camp.actor('staff');
  const open = await camp.attendance.checkIn(staff, { personId: ben.id, method: 'qr' });
  if (!open.ok) {
    throw new Error('check-in refused in test setup');
  }
  const visitId = open.entry.id;
  camp.at(NOON);
  await camp.attendance.checkOut(staff, { personId: ben.id });

  return { camp, admin, staff, benId: ben.id, visitId };
}

const correction = (
  visitId: string,
  overrides: Partial<{ checkedInAt: string; checkedOutAt: string; reason: string }> = {},
) => ({
  visitId,
  checkedInAt: GOOD_IN,
  checkedOutAt: GOOD_OUT,
  reason: 'Badge scanned late',
  ...overrides,
});

describe('AttendanceService.correctVisit', () => {
  it('refuses staff (attendance:record only) and a viewer or instructor with a permission error (403)', async () => {
    const { camp, staff, visitId } = await build();
    expect((await thrown(() => camp.attendance.correctVisit(staff, correction(visitId)))).statusCode).toBe(403);
    expect(
      (await thrown(() => camp.attendance.correctVisit(camp.actor('viewer'), correction(visitId)))).statusCode,
    ).toBe(403);
    expect(
      (await thrown(() => camp.attendance.correctVisit(camp.actor('teacher'), correction(visitId)))).statusCode,
    ).toBe(403);
  });

  it('refuses a blank reason', async () => {
    const { camp, admin, visitId } = await build();
    expect(await camp.attendance.correctVisit(admin, correction(visitId, { reason: '   ' }))).toEqual({
      ok: false,
      reason: 'reason_required',
    });
  });

  it('refuses check-out before check-in', async () => {
    const { camp, admin, visitId } = await build();
    expect(
      await camp.attendance.correctVisit(admin, correction(visitId, { checkedInAt: GOOD_OUT, checkedOutAt: GOOD_IN })),
    ).toEqual({ ok: false, reason: 'check_out_before_check_in' });
  });

  it('updates both times and writes one audit entry with the old and new times and the reason', async () => {
    const { camp, admin, visitId, benId } = await build();
    const result = await camp.attendance.correctVisit(admin, correction(visitId));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.entry.id).toBe(visitId);
    expect(result.entry.checkedInAt).toBe('2027-07-10T08:30:00.000Z');
    expect(result.entry.checkedOutAt).toBe('2027-07-10T11:45:00.000Z');

    const entries = camp.audit().filter(a => a.action === 'attendance.correct');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      orgId: camp.orgId,
      actorId: admin.userId,
      entity: 'check_in',
      entityId: visitId,
      data: {
        personId: benId,
        previousCheckedInAt: '2027-07-10T09:00:00.000Z',
        previousCheckedOutAt: '2027-07-10T12:00:00.000Z',
        checkedInAt: '2027-07-10T08:30:00.000Z',
        checkedOutAt: '2027-07-10T11:45:00.000Z',
        reason: 'Badge scanned late',
      },
    });
  });

  it('refuses an open visit (a check-out is the way to close it) and changes nothing', async () => {
    const { camp, admin, staff } = await build();
    const second = await camp.people.create(admin, {
      phone: '+1 555 0100',
      givenName: 'Cy',
      familyName: 'Open',
      roles: ['participant'],
      dateOfBirth: '1992-01-01',
    });
    await camp.memberships.add(admin, {
      personId: second.id,
      plan: 'Summer',
      startsOn: '2027-07-01',
      endsOn: '2027-08-31',
    });
    const open = await camp.attendance.checkIn(staff, { personId: second.id, method: 'qr' });
    if (!open.ok) {
      throw new Error('check-in refused in test setup');
    }
    expect(await camp.attendance.correctVisit(admin, correction(open.entry.id))).toEqual({
      ok: false,
      reason: 'still_open',
    });
    expect(camp.audit().filter(a => a.action === 'attendance.correct')).toHaveLength(0);
  });

  it('does not find a visit of another camp', async () => {
    const { camp, admin } = await build();
    const ownerId = camp.actor('owner').userId;
    const other = await camp.store.createWithOwner(
      { name: 'Other Camp', slug: 'other-camp', timezone: 'UTC' },
      ownerId,
    );
    const otherOwner = { userId: ownerId, orgId: other.id, role: 'owner' as const };
    const person = await camp.people.create(otherOwner, {
      phone: '+1 555 0100',
      givenName: 'Dee',
      familyName: 'Other',
      roles: ['participant'],
      dateOfBirth: '1990-01-01',
    });
    // An override check-in (an owner may override a missing membership) gives the other camp an open visit to point at.
    const checkedIn = await camp.attendance.checkIn(otherOwner, {
      personId: person.id,
      method: 'manual',
      overrideReason: 'Test visit',
    });
    if (!checkedIn.ok) {
      throw new Error('check-in refused in test setup');
    }
    await camp.attendance.checkOut(otherOwner, { personId: person.id });

    expect(await camp.attendance.correctVisit(admin, correction(checkedIn.entry.id))).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  it('refuses a correction that puts a time more than a few minutes ahead of now', async () => {
    const { camp, admin, visitId } = await build();
    expect(
      await camp.attendance.correctVisit(admin, correction(visitId, { checkedOutAt: '2027-07-10T13:00:00Z' })),
    ).toEqual({ ok: false, reason: 'in_future' });
  });
});
