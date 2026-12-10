import { describe, expect, it } from 'vitest';
import type { Actor } from '@buxa/domain';
import { createProjectInviteService } from '../createProjectInviteService';
import { InMemoryProjectInviteRepository } from '../InMemoryProjectInviteRepository';
import { RecordingInviteEmailSender } from '../../invites/email/RecordingInviteEmailSender';

const CAMP_A = '00000000-0000-4000-8000-00000000000a';
const CAMP_B = '00000000-0000-4000-8000-00000000000b';
const ADMIN = '00000000-0000-4000-8000-000000000001';
const OWNER = '00000000-0000-4000-8000-000000000002';
const CREATOR = '00000000-0000-4000-8000-000000000003';
const OTHER_STAFF = '00000000-0000-4000-8000-000000000004';
const NEW_LOGIN = '00000000-0000-4000-8000-000000000005';

const actor = (userId: string, role: Actor['role'], orgId = CAMP_A): Actor => ({
  userId,
  orgId,
  role,
  instructor: false,
});

/** The token is the last path segment of the link in the email. */
const tokenFrom = (text: string): string => /accept\/([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? '';

function setup(now = new Date('2026-12-10T09:00:00Z')) {
  let clock = now;
  const invites = new InMemoryProjectInviteRepository(() => clock);
  const sender = new RecordingInviteEmailSender();
  const service = createProjectInviteService({
    invites,
    sender,
    buildAcceptUrl: token => `https://camp.example.test/accept/${token}`,
    now: () => clock,
  });
  const board = invites.addBoard(CAMP_A, CREATOR);
  invites.campMembers.add(`${CAMP_A}|${CREATOR}`);

  return {
    invites,
    sender,
    service,
    board,
    setNow: (next: Date) => {
      clock = next;
    },
  };
}

describe('adding someone to a project', () => {
  it('adds a camp person who already has a login at once', async () => {
    const { invites, service, board } = setup();
    const person = invites.addPerson(CAMP_A, 'sam.okafor@example.test', 'Sam Okafor', OTHER_STAFF);

    const result = await service.addToProject(actor(CREATOR, 'staff'), board.id, { email: 'Sam.Okafor@example.test' });

    expect(result).toEqual({ kind: 'added', personId: person.id });
    expect(invites.members.has(`${board.id}|${OTHER_STAFF}`)).toBe(true);
    expect(invites.invites).toHaveLength(0);
  });

  it('refuses a person who is already on the project', async () => {
    const { invites, service, board } = setup();
    invites.addPerson(CAMP_A, 'sam.okafor@example.test', 'Sam Okafor', OTHER_STAFF);
    invites.members.add(`${board.id}|${OTHER_STAFF}`);

    await expect(
      service.addToProject(actor(CREATOR, 'staff'), board.id, { email: 'sam.okafor@example.test' }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('for an unknown email, creates the person and sends an invite that expires in 7 days', async () => {
    const { invites, sender, service, board } = setup();

    const result = await service.addToProject(actor(ADMIN, 'admin'), board.id, {
      email: 'jordan.lee@example.test',
      givenName: 'Jordan',
      familyName: 'Lee',
      phone: '0400 000 000',
      dateOfBirth: '1990-04-02',
    });

    expect(result.kind).toBe('invited');
    expect(invites.people.some(p => p.email === 'jordan.lee@example.test' && p.userId === null)).toBe(true);
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0].to).toBe('jordan.lee@example.test');
    expect(tokenFrom(sender.sent[0].text)).not.toBe('');
    if (result.kind === 'invited') {
      expect(new Date(result.invite.expiresAt).getTime() - new Date('2026-12-10T09:00:00Z').getTime()).toBe(
        7 * 24 * 60 * 60 * 1000,
      );
    }
  });

  it('asks for the name, phone and date of birth when the email is unknown', async () => {
    const { service, board } = setup();

    await expect(
      service.addToProject(actor(ADMIN, 'admin'), board.id, { email: 'jordan.lee@example.test' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service.addToProject(actor(ADMIN, 'admin'), board.id, {
        email: 'jordan.lee@example.test',
        givenName: 'Jordan',
        familyName: 'Lee',
        phone: '0400 000 000',
        dateOfBirth: '1990-02-31',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('the email text carries no phone, date of birth or other personal detail', async () => {
    const { sender, service, board } = setup();

    await service.addToProject(actor(ADMIN, 'admin'), board.id, {
      email: 'jordan.lee@example.test',
      givenName: 'Jordan',
      familyName: 'Lee',
      phone: '0400 000 000',
      dateOfBirth: '1990-04-02',
    });

    expect(sender.sent[0].text).not.toContain('0400 000 000');
    expect(sender.sent[0].text).not.toContain('1990-04-02');
    expect(sender.sent[0].text).not.toContain('Jordan');
  });

  it('when the sender fails, the invite row stays and the caller is told to send it again', async () => {
    const { invites, sender, service, board } = setup();
    sender.failNext = true;

    await expect(
      service.addToProject(actor(ADMIN, 'admin'), board.id, {
        email: 'jordan.lee@example.test',
        givenName: 'Jordan',
        familyName: 'Lee',
        phone: '0400 000 000',
        dateOfBirth: '1990-04-02',
      }),
    ).rejects.toMatchObject({ statusCode: 502 });
    expect(invites.invites).toHaveLength(1);
  });
});

describe('who may invite', () => {
  it('lets an admin and the project creator invite', async () => {
    const { service, board } = setup();
    const details = {
      email: 'a@example.test',
      givenName: 'A',
      familyName: 'B',
      phone: '0400',
      dateOfBirth: '1990-04-02',
    };

    await expect(service.addToProject(actor(ADMIN, 'admin'), board.id, details)).resolves.toMatchObject({
      kind: 'invited',
    });
    await expect(
      service.addToProject(actor(CREATOR, 'staff'), board.id, { ...details, email: 'c@example.test' }),
    ).resolves.toMatchObject({ kind: 'invited' });
  });

  it('refuses a staff member who is only a member of the project', async () => {
    const { invites, service, board } = setup();
    invites.members.add(`${board.id}|${OTHER_STAFF}`);

    await expect(
      service.addToProject(actor(OTHER_STAFF, 'staff'), board.id, {
        email: 'a@example.test',
        givenName: 'A',
        familyName: 'B',
        phone: '0400',
        dateOfBirth: '1990-04-02',
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(invites.invites).toHaveLength(0);
  });

  it('reads a project from another camp as not found', async () => {
    const { invites, service } = setup();
    const otherCamp = invites.addBoard(CAMP_B, OWNER);

    await expect(
      service.addToProject(actor(ADMIN, 'admin', CAMP_A), otherCamp.id, { email: 'a@example.test' }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('accepting an invite', () => {
  async function invite(email = 'jordan.lee@example.test') {
    const ctx = setup();
    await ctx.service.addToProject(actor(CREATOR, 'staff'), ctx.board.id, {
      email,
      givenName: 'Jordan',
      familyName: 'Lee',
      phone: '0400 000 000',
      dateOfBirth: '1990-04-02',
    });

    return { ...ctx, token: tokenFrom(ctx.sender.sent[0].text) };
  }

  it('links the new login to the person and adds the project membership, once', async () => {
    const { invites, service, board, token } = await invite();
    const session = { userId: NEW_LOGIN, email: 'jordan.lee@example.test', orgId: null };

    await expect(service.accept(session, token)).resolves.toEqual({ orgId: CAMP_A, boardId: board.id });

    expect(invites.people.find(p => p.email === 'jordan.lee@example.test')?.userId).toBe(NEW_LOGIN);
    expect(invites.members.has(`${board.id}|${NEW_LOGIN}`)).toBe(true);
    expect(invites.campMembers.has(`${CAMP_A}|${NEW_LOGIN}`)).toBe(true);
    // Single use: the same link does not work twice.
    await expect(service.accept(session, token)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('refuses an expired invite the same way as an unknown one', async () => {
    const { service, token, setNow } = await invite();
    setNow(new Date('2026-12-18T09:00:00Z'));

    await expect(
      service.accept({ userId: NEW_LOGIN, email: 'jordan.lee@example.test', orgId: null }, token),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('refuses a login with another email', async () => {
    const { invites, service, token } = await invite();

    await expect(
      service.accept({ userId: NEW_LOGIN, email: 'someone.else@example.test', orgId: null }, token),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(invites.people.find(p => p.email === 'jordan.lee@example.test')?.userId).toBeNull();
  });

  it('refuses an invite from camp A in a session that is in camp B', async () => {
    const { invites, service, token, board } = await invite();

    await expect(
      service.accept({ userId: NEW_LOGIN, email: 'jordan.lee@example.test', orgId: CAMP_B }, token),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(invites.people.find(p => p.email === 'jordan.lee@example.test')?.userId).toBeNull();
    expect(invites.members.has(`${board.id}|${NEW_LOGIN}`)).toBe(false);
  });

  it('refuses a token that does not look like an invite token', async () => {
    const { service } = await invite();

    await expect(
      service.accept({ userId: NEW_LOGIN, email: 'jordan.lee@example.test', orgId: null }, 'not a token'),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('resending and cancelling', () => {
  it('a resent invite gets a new link, and the old link stops working', async () => {
    const { invites, sender, service, board } = setup();
    await service.addToProject(actor(CREATOR, 'staff'), board.id, {
      email: 'jordan.lee@example.test',
      givenName: 'Jordan',
      familyName: 'Lee',
      phone: '0400',
      dateOfBirth: '1990-04-02',
    });
    const first = tokenFrom(sender.sent[0].text);
    const [row] = await service.listInvites(actor(CREATOR, 'staff'), board.id);

    await service.resendInvite(actor(CREATOR, 'staff'), board.id, row.id);
    const second = tokenFrom(sender.sent[1].text);

    expect(second).not.toBe(first);
    await expect(
      service.accept({ userId: NEW_LOGIN, email: 'jordan.lee@example.test', orgId: null }, first),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      service.accept({ userId: NEW_LOGIN, email: 'jordan.lee@example.test', orgId: null }, second),
    ).resolves.toMatchObject({ boardId: board.id });
    expect(invites.audit).toContain('project.invite_resend');
  });

  it('a cancelled invite can no longer be accepted', async () => {
    const { service, board, sender } = setup();
    await service.addToProject(actor(CREATOR, 'staff'), board.id, {
      email: 'jordan.lee@example.test',
      givenName: 'Jordan',
      familyName: 'Lee',
      phone: '0400',
      dateOfBirth: '1990-04-02',
    });
    const token = tokenFrom(sender.sent[0].text);
    const [row] = await service.listInvites(actor(CREATOR, 'staff'), board.id);

    await service.cancelInvite(actor(CREATOR, 'staff'), board.id, row.id);

    await expect(
      service.accept({ userId: NEW_LOGIN, email: 'jordan.lee@example.test', orgId: null }, token),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('a staff member who is not the creator cannot cancel or list invites', async () => {
    const { service, board, sender, invites } = setup();
    await service.addToProject(actor(CREATOR, 'staff'), board.id, {
      email: 'jordan.lee@example.test',
      givenName: 'Jordan',
      familyName: 'Lee',
      phone: '0400',
      dateOfBirth: '1990-04-02',
    });
    const [row] = await service.listInvites(actor(CREATOR, 'staff'), board.id);
    invites.members.add(`${board.id}|${OTHER_STAFF}`);

    await expect(service.listInvites(actor(OTHER_STAFF, 'staff'), board.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.cancelInvite(actor(OTHER_STAFF, 'staff'), board.id, row.id)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(sender.sent).toHaveLength(1);
  });
});
