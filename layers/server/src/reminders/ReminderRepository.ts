import type { ReminderStatus } from './reminderRules';

/*
 * The storage port for reminders. The in-memory adapter below is what the tests use. It enforces the same rule the database does
 * (migration 0033): one send record per (reminder, recipient, session). claimSend is the idempotency gate: a send happens only when
 * the claim succeeds, so a second run of the job finds the claim and sends nothing.
 */

export interface ReminderRecord {
  id: string;
  sessionId: string;
  body: string;
  sendAt: Date;
  status: ReminderStatus;
  sessionName: string | null;
  sessionStartsAt: Date;
}

/** A guardian of a camper enrolled in the session. The address is used to send only; it is never shown in a preview. */
export interface SessionRecipient {
  personId: string;
  email: string;
}

export interface SendKey {
  reminderId: string;
  personId: string;
  sessionId: string;
}

export interface SendOutcome {
  status: 'sent' | 'failed';
  providerMessageId: string | null;
}

export interface ReminderRepository {
  /** Every reminder still scheduled (due or not). The caller decides which are due. */
  listScheduled(): Promise<ReminderRecord[]>;
  createReminder(input: { sessionId: string; body: string; sendAt: Date }): Promise<ReminderRecord>;
  findReminder(reminderId: string): Promise<ReminderRecord | null>;
  /** The given and family names of the campers enrolled in a session. Used only to check a body at save. */
  sessionCamperNames(sessionId: string): Promise<string[]>;
  /** The guardians of the campers enrolled in a session, one row per guardian. */
  sessionRecipients(sessionId: string): Promise<SessionRecipient[]>;
  /** Claims the send for one recipient. Returns false when that send already exists, in any state. */
  claimSend(key: SendKey): Promise<boolean>;
  /** Records the provider's answer on a claimed send. Stores the message id and a status only. */
  finishSend(key: SendKey, outcome: SendOutcome): Promise<void>;
  markSent(reminderId: string, at: Date): Promise<void>;
}

export interface InMemoryCamper {
  sessionId: string;
  givenName: string;
  familyName: string;
  guardians: { personId: string; email: string | null }[];
}

interface StoredSend {
  key: SendKey;
  status: 'claimed' | 'sent' | 'failed';
  providerMessageId: string | null;
}

/** An in-memory adapter for tests and development. It keeps the same unique rule as the database. */
export class InMemoryReminderRepository implements ReminderRepository {
  private readonly reminders = new Map<string, ReminderRecord>();
  private readonly sends = new Map<string, StoredSend>();
  private nextId = 1;

  constructor(
    private readonly campers: InMemoryCamper[] = [],
    private readonly sessionNames: Record<string, { name: string | null; startsAt: Date }> = {},
  ) {}

  async listScheduled(): Promise<ReminderRecord[]> {
    return [...this.reminders.values()].filter(r => r.status === 'scheduled').map(r => ({ ...r }));
  }

  async createReminder(input: { sessionId: string; body: string; sendAt: Date }): Promise<ReminderRecord> {
    const session = this.sessionNames[input.sessionId];
    if (!session) {
      throw new Error('The session does not exist in this camp.');
    }
    const record: ReminderRecord = {
      id: `reminder-${this.nextId++}`,
      sessionId: input.sessionId,
      body: input.body,
      sendAt: new Date(input.sendAt),
      status: 'scheduled',
      sessionName: session.name,
      sessionStartsAt: new Date(session.startsAt),
    };
    this.reminders.set(record.id, record);

    return { ...record };
  }

  async findReminder(reminderId: string): Promise<ReminderRecord | null> {
    const record = this.reminders.get(reminderId);

    return record ? { ...record } : null;
  }

  async sessionCamperNames(sessionId: string): Promise<string[]> {
    return this.campers.filter(c => c.sessionId === sessionId).flatMap(c => [c.givenName, c.familyName]);
  }

  async sessionRecipients(sessionId: string): Promise<SessionRecipient[]> {
    const seen = new Map<string, SessionRecipient>();
    for (const camper of this.campers.filter(c => c.sessionId === sessionId)) {
      for (const guardian of camper.guardians) {
        if (guardian.email && !seen.has(guardian.personId)) {
          seen.set(guardian.personId, { personId: guardian.personId, email: guardian.email });
        }
      }
    }

    return [...seen.values()];
  }

  async claimSend(key: SendKey): Promise<boolean> {
    const id = sendKeyId(key);
    if (this.sends.has(id)) {
      return false;
    }
    this.sends.set(id, { key, status: 'claimed', providerMessageId: null });

    return true;
  }

  async finishSend(key: SendKey, outcome: SendOutcome): Promise<void> {
    const id = sendKeyId(key);
    const stored = this.sends.get(id);
    if (!stored) {
      throw new Error('The send was not claimed.');
    }
    this.sends.set(id, { key, ...outcome });
  }

  async markSent(reminderId: string): Promise<void> {
    const record = this.reminders.get(reminderId);
    if (record) {
      record.status = 'sent';
    }
  }

  /** How many send records exist for a reminder. For tests. */
  sendCount(reminderId: string): number {
    return [...this.sends.values()].filter(s => s.key.reminderId === reminderId).length;
  }

  /** The stored send outcomes for a reminder, without any message body (there is none). For tests. */
  outcomes(reminderId: string): { status: StoredSend['status']; providerMessageId: string | null }[] {
    return [...this.sends.values()]
      .filter(s => s.key.reminderId === reminderId)
      .map(({ status, providerMessageId }) => ({ status, providerMessageId }));
  }
}

function sendKeyId(key: SendKey): string {
  return `${key.reminderId}|${key.personId}|${key.sessionId}`;
}
