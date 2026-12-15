import { describe, expect, it } from 'vitest';
import type { Enrolment } from '@buxa/contracts';
import {
  buildPanelRows,
  filterCounts,
  filterPanelRows,
  parseEnrolmentFilter,
  waitlistBanner,
  type HeldPlace,
} from '../enrolmentRows';

const enrolment = (id: string, status: Enrolment['status'], enrolledAt: string, camperName = id): Enrolment =>
  ({ id, classId: 'c1', className: 'Swim', camperId: `cp-${id}`, camperName, status, enrolledAt }) as Enrolment;

const holds: HeldPlace[] = [{ id: 'h1', householdName: 'Lovelace household', expiresAt: '2027-07-10T09:15:00.000Z' }];

describe('buildPanelRows', () => {
  const rows = buildPanelRows(
    [
      enrolment('late', 'enrolled', '2027-07-02T10:00:00.000Z', 'Late Enrolled'),
      enrolment('early', 'enrolled', '2027-07-01T10:00:00.000Z', 'Early Enrolled'),
      enrolment('w2', 'waitlisted', '2027-07-04T10:00:00.000Z', 'Second Waiting'),
      enrolment('w1', 'waitlisted', '2027-07-03T10:00:00.000Z', 'First Waiting'),
      enrolment('gone', 'cancelled', '2027-07-01T09:00:00.000Z', 'Cancelled'),
    ],
    holds,
  );

  it('lists enrolled campers by date, then the waitlist by position, then held places, and leaves out cancellations', () => {
    expect(rows.map(r => r.name)).toEqual([
      'Early Enrolled',
      'Late Enrolled',
      'First Waiting',
      'Second Waiting',
      'Lovelace household',
    ]);
  });

  it('numbers the waitlist from 1 in the order people joined, and gives only waitlisted rows a position', () => {
    expect(rows.filter(r => r.kind === 'waitlisted').map(r => r.position)).toEqual([1, 2]);
    expect(rows.find(r => r.kind === 'enrolled')?.position).toBeNull();
  });

  it('gives held places no enrolment id, so there is nothing to withdraw', () => {
    expect(rows.find(r => r.kind === 'held')?.enrolmentId).toBeNull();
    expect(rows.find(r => r.kind === 'enrolled')?.enrolmentId).toBe('early');
  });
});

describe('filters', () => {
  const rows = buildPanelRows(
    [enrolment('a', 'enrolled', '2027-07-01T10:00:00.000Z'), enrolment('b', 'waitlisted', '2027-07-02T10:00:00.000Z')],
    holds,
  );

  it('counts every kind of place for the filter labels', () => {
    expect(filterCounts(rows)).toEqual({ all: 3, enrolled: 1, waitlisted: 1, held: 1 });
  });

  it('keeps one kind of place for its filter, and everything for all', () => {
    expect(filterPanelRows(rows, 'waitlisted').map(r => r.kind)).toEqual(['waitlisted']);
    expect(filterPanelRows(rows, 'all')).toHaveLength(3);
  });

  it('reads a filter from the URL, and falls back to all for anything unknown', () => {
    expect(parseEnrolmentFilter('held')).toBe('held');
    expect(parseEnrolmentFilter('nonsense')).toBe('all');
    expect(parseEnrolmentFilter(['held'])).toBe('all');
    expect(parseEnrolmentFilter(undefined)).toBe('all');
  });
});

describe('waitlistBanner', () => {
  const waiting = buildPanelRows([enrolment('w', 'waitlisted', '2027-07-01T10:00:00.000Z', 'Theo Brandt')], []);

  it('shows only when a place is free and someone is waiting', () => {
    expect(waitlistBanner(1, waiting)).toEqual({ free: 1, first: 'Theo Brandt' });
    expect(waitlistBanner(0, waiting)).toBeNull();
    expect(waitlistBanner(2, [])).toBeNull();
  });
});
