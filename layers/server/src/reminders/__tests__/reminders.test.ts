import { describe, expect, it, vi } from 'vitest';
import type { InviteEmail } from '../../invites/email/InviteEmailSender';
import { reminderEmail } from '../reminderEmail';
import { checkReminderBody, dueReminders, isReminderDue, sendAtDaysBefore } from '../reminderRules';
import { InMemoryReminderRepository, type InMemoryCamper } from '../ReminderRepository';
import {
  previewReminder,
  RemindersDisabledError,
  runDueReminders,
  scheduleReminder,
  type ReminderDeps,
} from '../reminderService';

const SESSION = 'session-1';
const OTHER_SESSION = 'session-2';
const STARTS = new Date('2026-12-30T09:00:00.000Z');
const SEND_AT = sendAtDaysBefore(STARTS, 7); // 2026-12-23T09:00:00Z
const BODY =
  'Please pack a water bottle, sun cream and a change of clothes.\n\nClosed-toe shoes are needed for the forest walk.';

/** Two campers in the session with overlapping guardians, and one camper in another session. */
const CAMPERS: InMemoryCamper[] = [
  {
    sessionId: SESSION,
    givenName: 'Ada',
    familyName: 'Lovelace',
    guardians: [{ personId: 'guardian-1', email: 'g1@family.example.test' }],
  },
  {
    sessionId: SESSION,
    givenName: 'Ben',
    familyName: 'Hart',
    guardians: [
      { personId: 'guardian-1', email: 'g1@family.example.test' },
      { personId: 'guardian-2', email: 'g2@family.example.test' },
      { personId: 'guardian-3', email: null },
    ],
  },
  {
    sessionId: OTHER_SESSION,
    givenName: 'Carl',
    familyName: 'Ng',
    guardians: [{ personId: 'guardian-4', email: 'g4@family.example.test' }],
  },
];

const SESSIONS = {
  [SESSION]: { name: 'Forest week', startsAt: STARTS },
  [OTHER_SESSION]: { name: 'River week', startsAt: STARTS },
};

function fakeMailer() {
  let n = 0;
  const send = vi.fn<(email: InviteEmail) => Promise<{ providerMessageId: string }>>(() =>
    Promise.resolve({ providerMessageId: `msg_${++n}` }),
  );

  return { send };
}

function setup(enabled = true) {
  const repo = new InMemoryReminderRepository(CAMPERS, SESSIONS);
  const mailer = fakeMailer();
  const deps: ReminderDeps = { repo, mailer, enabled };

  return { repo, mailer, deps };
}

describe('when a reminder is due (pure)', () => {
  it('is not due before its send time, and is due at and after it', () => {
    const reminder = { id: 'r', status: 'scheduled' as const, sendAt: SEND_AT };
    expect(isReminderDue(reminder, new Date(SEND_AT.getTime() - 1))).toBe(false);
    expect(isReminderDue(reminder, SEND_AT)).toBe(true);
    expect(isReminderDue(reminder, new Date(SEND_AT.getTime() + 60_000))).toBe(true);
  });

  it('never treats a sent or cancelled reminder as due', () => {
    expect(isReminderDue({ id: 'a', status: 'sent', sendAt: SEND_AT }, STARTS)).toBe(false);
    expect(isReminderDue({ id: 'b', status: 'cancelled', sendAt: SEND_AT }, STARTS)).toBe(false);
  });

  it('returns only the due reminders, earliest first, and leaves the input unchanged', () => {
    const input = [
      { id: 'late', status: 'scheduled' as const, sendAt: new Date('2026-12-24T00:00:00Z') },
      { id: 'early', status: 'scheduled' as const, sendAt: new Date('2026-12-20T00:00:00Z') },
      { id: 'future', status: 'scheduled' as const, sendAt: new Date('2027-01-01T00:00:00Z') },
    ];
    const due = dueReminders(input, new Date('2026-12-25T00:00:00Z'));
    expect(due.map(r => r.id)).toEqual(['early', 'late']);
    expect(input.map(r => r.id)).toEqual(['late', 'early', 'future']);
  });

  it('computes the send time from the session start, whole days only', () => {
    expect(sendAtDaysBefore(STARTS, 7).toISOString()).toBe('2026-12-23T09:00:00.000Z');
    expect(() => sendAtDaysBefore(STARTS, 1.5)).toThrow();
    expect(() => sendAtDaysBefore(STARTS, -1)).toThrow();
  });
});

describe('the body rule at save', () => {
  it('accepts a plain what-to-bring body', () => {
    expect(checkReminderBody(BODY, ['Ada', 'Lovelace'])).toEqual({ ok: true });
  });

  it('refuses a body that names a camper in the session', () => {
    const result = checkReminderBody('Ada needs a hat.', ['Ada', 'Lovelace']);
    expect(result.ok).toBe(false);
  });

  it('matches a name as a whole word only', () => {
    expect(checkReminderBody('Adaptable kit for everyone.', ['Ada'])).toEqual({ ok: true });
  });

  it.each([
    'Bring the allergy card.',
    'Pack the EpiPen.',
    'Medication goes in the kit bag.',
    'Diagnosis forms are due.',
  ])('refuses a medical detail: %s', body => {
    expect(checkReminderBody(body, []).ok).toBe(false);
  });

  it('refuses an empty body', () => {
    expect(checkReminderBody('   ', []).ok).toBe(false);
  });
});

describe('the reminder email', () => {
  it('carries the session name, the start time and the staff body, and no recipient detail', () => {
    const email = reminderEmail({ sessionName: 'Forest week', sessionStartsAt: STARTS, body: BODY });
    expect(email.subject).toBe('Coming up: Forest week');
    expect(email.text).toContain('Closed-toe shoes');
    expect(email.text.toLowerCase()).not.toContain('lovelace');
    expect(email.html).not.toContain('@');
  });
});

describe('scheduling a reminder', () => {
  it('saves a reminder for a session with status scheduled', async () => {
    const { deps } = setup();
    const result = await scheduleReminder(deps, { sessionId: SESSION, body: BODY, sendAt: SEND_AT });
    expect(result.status).toBe('scheduled');
  });

  it('refuses a body that names a camper, and saves nothing', async () => {
    const { deps, repo } = setup();
    await expect(
      scheduleReminder(deps, { sessionId: SESSION, body: 'Ben forgot his hat.', sendAt: SEND_AT }),
    ).rejects.toThrow(/camper/);
    expect(await repo.listScheduled()).toEqual([]);
  });

  it('does nothing when the flag is off', async () => {
    const { deps, repo } = setup(false);
    await expect(scheduleReminder(deps, { sessionId: SESSION, body: BODY, sendAt: SEND_AT })).rejects.toBeInstanceOf(
      RemindersDisabledError,
    );
    expect(await repo.listScheduled()).toEqual([]);
  });
});

describe('the staff preview', () => {
  it('renders the email and the recipient count without sending, and shows no address or name', async () => {
    const { deps, repo, mailer } = setup();
    const { reminderId } = await scheduleReminder(deps, { sessionId: SESSION, body: BODY, sendAt: SEND_AT });

    const preview = await previewReminder(deps, reminderId);

    expect(preview.recipientCount).toBe(2);
    expect(mailer.send).not.toHaveBeenCalled();
    expect(repo.sendCount(reminderId)).toBe(0);
    const everything = `${preview.subject}\n${preview.text}\n${preview.html}`;
    expect(everything).not.toContain('@');
    expect(everything.toLowerCase()).not.toContain('family.example');
    expect(everything).not.toContain('Ada');
    expect(everything).not.toContain('Hart');
  });

  it('is refused when the flag is off', async () => {
    const { deps } = setup(false);
    await expect(previewReminder(deps, 'reminder-1')).rejects.toBeInstanceOf(RemindersDisabledError);
  });
});

describe('the reminder job', () => {
  it('sends nothing when the flag is off, even for a due reminder', async () => {
    const { repo, mailer, deps } = setup(true);
    const { reminderId } = await scheduleReminder(deps, { sessionId: SESSION, body: BODY, sendAt: SEND_AT });
    const off = { ...deps, enabled: false };

    expect(await runDueReminders(off, new Date('2027-01-01T00:00:00Z'))).toEqual({ status: 'disabled' });
    expect(mailer.send).not.toHaveBeenCalled();
    expect(repo.sendCount(reminderId)).toBe(0);
  });

  it('does not send a reminder that is not yet due', async () => {
    const { repo, mailer, deps } = setup();
    const { reminderId } = await scheduleReminder(deps, { sessionId: SESSION, body: BODY, sendAt: SEND_AT });

    const result = await runDueReminders(deps, new Date(SEND_AT.getTime() - 1000));

    expect(result).toEqual({ status: 'ran', reminders: 0, sent: 0, skipped: 0, failed: 0 });
    expect(mailer.send).not.toHaveBeenCalled();
    expect(repo.sendCount(reminderId)).toBe(0);
  });

  it('sends a due reminder once per guardian, and records the provider id and status only', async () => {
    const { repo, mailer, deps } = setup();
    const { reminderId } = await scheduleReminder(deps, { sessionId: SESSION, body: BODY, sendAt: SEND_AT });

    const result = await runDueReminders(deps, SEND_AT);

    expect(result).toEqual({ status: 'ran', reminders: 1, sent: 2, skipped: 0, failed: 0 });
    const addresses = mailer.send.mock.calls.map(call => call[0].to).sort();
    expect(addresses).toEqual(['g1@family.example.test', 'g2@family.example.test']);
    expect(repo.outcomes(reminderId)).toEqual([
      { status: 'sent', providerMessageId: 'msg_1' },
      { status: 'sent', providerMessageId: 'msg_2' },
    ]);
  });

  it('the same reminder run twice sends each message once (exit test)', async () => {
    const { repo, mailer, deps } = setup();
    const { reminderId } = await scheduleReminder(deps, { sessionId: SESSION, body: BODY, sendAt: SEND_AT });

    await runDueReminders(deps, SEND_AT);
    const second = await runDueReminders(deps, new Date(SEND_AT.getTime() + 3_600_000));

    expect(mailer.send).toHaveBeenCalledTimes(2);
    expect(second).toEqual({ status: 'ran', reminders: 0, sent: 0, skipped: 0, failed: 0 });
    expect(repo.sendCount(reminderId)).toBe(2);
  });

  it('a second run finds the claims if the reminder was not marked sent (claim is the gate)', async () => {
    const { repo, mailer, deps } = setup();
    const { reminderId } = await scheduleReminder(deps, { sessionId: SESSION, body: BODY, sendAt: SEND_AT });
    // Simulate a lost status update: the reminder stays scheduled after the first run.
    const markSent = vi.spyOn(repo, 'markSent').mockResolvedValue(undefined);

    await runDueReminders(deps, SEND_AT);
    const again = await runDueReminders(deps, SEND_AT);

    expect(again.status === 'ran' && again.skipped).toBe(2);
    expect(again.status === 'ran' && again.sent).toBe(0);
    expect(mailer.send).toHaveBeenCalledTimes(2);
    expect(repo.sendCount(reminderId)).toBe(2);
    markSent.mockRestore();
  });

  it('records a failed send with no message id and does not retry it on the next run', async () => {
    const { repo, mailer, deps } = setup();
    const { reminderId } = await scheduleReminder(deps, { sessionId: SESSION, body: BODY, sendAt: SEND_AT });
    mailer.send.mockRejectedValueOnce(new Error('Resend answered 500 for a key sk_live_secret'));

    const first = await runDueReminders(deps, SEND_AT);
    const second = await runDueReminders(deps, SEND_AT);

    expect(first.status === 'ran' && first.failed).toBe(1);
    expect(second.status === 'ran' && second.sent).toBe(0);
    expect(repo.outcomes(reminderId)).toContainEqual({ status: 'failed', providerMessageId: null });
    expect(JSON.stringify(repo.outcomes(reminderId))).not.toContain('sk_live');
  });

  it('a reminder for one session never reaches a guardian of another session', async () => {
    const { mailer, deps } = setup();
    await scheduleReminder(deps, { sessionId: SESSION, body: BODY, sendAt: SEND_AT });

    await runDueReminders(deps, SEND_AT);

    const addresses = mailer.send.mock.calls.map(call => call[0].to);
    expect(addresses).not.toContain('g4@family.example.test');
  });
});
