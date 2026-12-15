import { describe, expect, it } from 'vitest';
import {
  decideTransition,
  isPastExpiry,
  PROPOSAL_STATUSES,
  proposalExpiresAt,
  proposalPayloadRefusal,
  type ProposalStatus,
} from '../src';

const ALLOWED: Array<[ProposalStatus, ProposalStatus]> = [
  ['proposed', 'approved'],
  ['proposed', 'rejected'],
  ['proposed', 'expired'],
  ['approved', 'applied'],
];

describe('proposal transitions', () => {
  it.each(ALLOWED)('allows %s to %s', (from, to) => {
    expect(decideTransition(from, to)).toEqual({ allow: true });
  });

  // Every pair of statuses that is not in ALLOWED is refused, including each status moving to itself.
  const refused: Array<[ProposalStatus, ProposalStatus]> = [];
  for (const from of PROPOSAL_STATUSES) {
    for (const to of PROPOSAL_STATUSES) {
      if (!ALLOWED.some(([a, b]) => a === from && b === to)) {
        refused.push([from, to]);
      }
    }
  }

  it.each(refused)('refuses %s to %s', (from, to) => {
    expect(decideTransition(from, to)).toEqual({ allow: false, reason: 'not_allowed' });
  });

  it('has exactly four allowed transitions out of the twenty-five pairs', () => {
    expect(ALLOWED).toHaveLength(4);
    expect(refused).toHaveLength(PROPOSAL_STATUSES.length ** 2 - 4);
  });

  it('refuses a status that is not one of the five, in either position', () => {
    expect(decideTransition('pending', 'approved')).toEqual({ allow: false, reason: 'unknown_status' });
    expect(decideTransition('proposed', 'confirmed')).toEqual({ allow: false, reason: 'unknown_status' });
    expect(decideTransition(undefined, 'approved')).toEqual({ allow: false, reason: 'unknown_status' });
    expect(decideTransition('proposed', null)).toEqual({ allow: false, reason: 'unknown_status' });
  });

  it('never lets an applied, rejected or expired proposal move on', () => {
    for (const terminal of ['applied', 'rejected', 'expired'] as const) {
      for (const to of PROPOSAL_STATUSES) {
        expect(decideTransition(terminal, to).allow).toBe(false);
      }
    }
  });

  it('never lets an approved proposal be rejected or expired after the approval', () => {
    expect(decideTransition('approved', 'rejected').allow).toBe(false);
    expect(decideTransition('approved', 'expired').allow).toBe(false);
    expect(decideTransition('approved', 'approved').allow).toBe(false);
  });
});

describe('proposal expiry', () => {
  const created = new Date('2026-12-01T09:00:00.000Z');

  it('expires 14 days after creation', () => {
    expect(proposalExpiresAt(created).toISOString()).toBe('2026-12-15T09:00:00.000Z');
  });

  it('is past expiry only strictly after expires_at', () => {
    const expires = proposalExpiresAt(created);
    expect(isPastExpiry(expires, new Date(expires.getTime() - 1))).toBe(false);
    expect(isPastExpiry(expires, expires)).toBe(false);
    expect(isPastExpiry(expires, new Date(expires.getTime() + 1))).toBe(true);
  });
});

describe('proposal payload', () => {
  it('accepts a plain object', () => {
    expect(proposalPayloadRefusal({ columnId: 'c1', priority: 'high' })).toBeNull();
  });

  it('refuses a non-object', () => {
    for (const bad of [null, 'text', 3, [1, 2], undefined]) {
      expect(proposalPayloadRefusal(bad)).toBe('not_an_object');
    }
  });

  it('refuses a payload over 8 KiB once stored as JSON', () => {
    expect(proposalPayloadRefusal({ text: 'x'.repeat(8 * 1024) })).toBe('too_large');
    expect(proposalPayloadRefusal({ text: 'x'.repeat(7 * 1024) })).toBeNull();
  });
});
