import { describe, expect, it } from 'vitest';
import {
  PROJECT_INVITE_DAYS,
  canAcceptProjectInvite,
  canInviteToProject,
  canResendProjectInvite,
  projectInviteExpiresAt,
  projectInviteStatus,
} from './projectInvites';

const now = new Date('2026-12-10T09:00:00Z');
const pending = { acceptedAt: null, cancelledAt: null, expiresAt: new Date('2026-12-17T09:00:00Z') };

describe('project invite expiry (7 days)', () => {
  it('expires 7 days after it is sent', () => {
    expect(PROJECT_INVITE_DAYS).toBe(7);
    expect(projectInviteExpiresAt(now).toISOString()).toBe('2026-12-17T09:00:00.000Z');
  });

  it('is pending before the expiry and expired at or after it', () => {
    expect(projectInviteStatus(pending, new Date('2026-12-17T08:59:59Z'))).toBe('pending');
    expect(projectInviteStatus(pending, new Date('2026-12-17T09:00:00Z'))).toBe('expired');
    expect(projectInviteStatus(pending, new Date('2026-12-20T00:00:00Z'))).toBe('expired');
  });

  it('an expired invite cannot be accepted, and can be sent again', () => {
    const later = new Date('2026-12-18T00:00:00Z');
    expect(canAcceptProjectInvite({ ...pending, email: 'a@example.test' }, 'a@example.test', later)).toEqual({
      allow: false,
      reason: 'expired',
    });
    expect(canResendProjectInvite(pending, later)).toBe(true);
  });
});

describe('project invite single use', () => {
  it('a used invite is reported as accepted, even after it would have expired', () => {
    const used = { ...pending, acceptedAt: new Date('2026-12-11T00:00:00Z') };
    expect(projectInviteStatus(used, new Date('2026-12-30T00:00:00Z'))).toBe('accepted');
  });

  it('a used invite cannot be accepted again or sent again', () => {
    const used = { ...pending, email: 'a@example.test', acceptedAt: new Date('2026-12-11T00:00:00Z') };
    expect(canAcceptProjectInvite(used, 'a@example.test', now)).toEqual({ allow: false, reason: 'used' });
    expect(canResendProjectInvite(used, now)).toBe(false);
  });

  it('a cancelled invite cannot be accepted or sent again', () => {
    const cancelled = { ...pending, email: 'a@example.test', cancelledAt: new Date('2026-12-10T08:00:00Z') };
    expect(projectInviteStatus(cancelled, now)).toBe('cancelled');
    expect(canAcceptProjectInvite(cancelled, 'a@example.test', now)).toEqual({ allow: false, reason: 'cancelled' });
    expect(canResendProjectInvite(cancelled, now)).toBe(false);
  });
});

describe('accepting a project invite: the email must match', () => {
  const invite = { ...pending, email: 'jordan.lee@example.test' };

  it('accepts the invited email, ignoring case and spaces', () => {
    expect(canAcceptProjectInvite(invite, ' Jordan.Lee@Example.test ', now)).toEqual({ allow: true });
  });

  it('refuses any other email', () => {
    expect(canAcceptProjectInvite(invite, 'someone.else@example.test', now)).toEqual({
      allow: false,
      reason: 'wrong_email',
    });
  });
});

describe('who may invite to a project', () => {
  const actor = (role: 'admin' | 'owner' | 'staff' | 'viewer') => ({ role, instructor: false });

  it('lets an admin and an owner invite to any project', () => {
    expect(canInviteToProject(actor('admin'), false)).toBe(true);
    expect(canInviteToProject(actor('owner'), false)).toBe(true);
  });

  it('lets the project creator invite, whatever their camp role', () => {
    expect(canInviteToProject(actor('staff'), true)).toBe(true);
    expect(canInviteToProject(actor('viewer'), true)).toBe(true);
  });

  it('refuses staff and viewers who are only members', () => {
    expect(canInviteToProject(actor('staff'), false)).toBe(false);
    expect(canInviteToProject(actor('viewer'), false)).toBe(false);
  });

  it('refuses an unknown role', () => {
    expect(canInviteToProject({ role: 'guest' as never, instructor: false }, true)).toBe(false);
  });
});
