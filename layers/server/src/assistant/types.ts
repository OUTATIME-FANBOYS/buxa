import type { Switches } from './switches';
import type { Actor } from '@buxa/domain';

/** A draft can be confirmed for this long after it is made, and no longer (docs/specs/agents.md; decided default). */
export const ASSISTANT_DRAFT_TTL_MS = 30 * 60 * 1000;

/** How long after creating a session the person can undo it. */
export const ASSISTANT_UNDO_MS = 10 * 60 * 1000;

/** The stored tool name of a draft that creates a session and its classes. */
export const PLAN_TOOL = 'session.propose';

export const ASSISTANT_DISABLED_MESSAGE =
  'The camp assistant is turned off for this camp. The camp owner can turn it on in the camp settings.';

export const ASSISTANT_FORBIDDEN_MESSAGE = 'Your role cannot do this';

export type DraftStatus =
  'pending' | 'confirmed' | 'changed' | 'refused' | 'expired' | 'discarded' | 'undone' | 'superseded';

/** The person's own identity in the camp. The assistant never has one of its own. */
export type AssistantCaller = Pick<Actor, 'userId' | 'orgId'>;

/** One proposed write. Stored with the request, the tool and its arguments, the current values and the decision. */
export interface DraftRecord {
  id: string;
  orgId: string;
  userId: string;
  requestText: string;
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  current: unknown;
  next: unknown;
  status: DraftStatus;
  createdAt: Date;
  expiresAt: Date;
  decidedAt: Date | null;
  decisionArgs: Record<string, unknown> | null;
  resultId: string | null;
  /** The progress of applying it (changeService), and whether the person asked to stop. */
  run?: Record<string, unknown> | null;
  stopRequested?: boolean;
}

export interface DraftPatch {
  status: DraftStatus;
  at: Date;
  decisionArgs?: Record<string, unknown> | null;
  resultId?: string | null;
}

/** Holds the drafts. A transition moves a draft from one status to another only if it is still in `from` (one decision wins). */
export interface DraftStore {
  insert(draft: DraftRecord): Promise<void>;
  saveRun(caller: AssistantCaller, draftId: string, run: Record<string, unknown>): Promise<void>;
  requestStop(caller: AssistantCaller, draftId: string): Promise<void>;
  find(caller: AssistantCaller, draftId: string): Promise<DraftRecord | null>;
  transition(caller: AssistantCaller, draftId: string, from: DraftStatus, patch: DraftPatch): Promise<boolean>;
  /** Removes the request text of the caller's never-confirmed drafts made before this. */
  forgetRequests(caller: AssistantCaller, before: Date): Promise<void>;
}

/** The camp's kill switch. Read by everyone in the camp; written only by the owner (the service and a database trigger both check). */
export interface KillSwitchStore {
  switches(caller: AssistantCaller): Promise<Switches>;
  setSwitches(caller: AssistantCaller, switches: Switches): Promise<void>;
  isEnabled(caller: AssistantCaller): Promise<boolean>;
  setEnabled(caller: AssistantCaller, enabled: boolean): Promise<void>;
  roles(caller: AssistantCaller): Promise<RoleSwitches>;
  setRoles(caller: AssistantCaller, roles: RoleSwitches): Promise<void>;
}

/** Who may use the assistant. `teachers` covers everyone in the camp who is not an admin or the owner. */
export interface RoleSwitches {
  admins: boolean;
  teachers: boolean;
}

/** One line of "Recent assistant activity". */
export interface AssistantActivity {
  at: string;
  person: string;
  /** The tool it was about, when there was one. */
  tool: string | null;
  action: string;
  result: string;
  /** The name of the session a plan was about. Other drafts keep record ids only, so they have none. */
  subject: string | null;
}

export type AssistantDecision = 'confirmed' | 'changed' | 'refused';
type PlanDecision = 'proposed' | 'created' | 'discarded' | 'undone';

export interface AssistantAuditData {
  /** Always `camp_assistant`. The person is the row's actor; this says the assistant did the work for them. */
  via: 'camp_assistant';
  request: string;
  tool: string | null;
  draft: { args: Record<string, unknown>; current: unknown; next: unknown } | null;
  /** For a plan, the decision is kept as text: proposed, created, discarded, undone or refused. */
  decision: AssistantDecision | PlanDecision | string;
  reason: string | null;
  result: string | null;
  enabled?: boolean;
}

/** One read tool call: the record ids it returned and the field names it dropped. Never a value, never the request text. */
interface AssistantReadAuditData {
  via: 'camp_assistant';
  tool: string;
  recordIds: string[];
  returned: number;
  total: number;
  truncated: boolean;
  /** The cursor this page started after (an id), or null for the first page. */
  cursorAfter: string | null;
  fieldsDropped: string[];
}

export interface AssistantAuditEntry {
  actor: AssistantCaller;
  action:
    | 'assistant.confirm'
    | 'assistant.change'
    | 'assistant.refuse'
    | 'assistant.kill_switch'
    | 'assistant.read'
    | 'assistant.propose'
    | 'assistant.create_session'
    | 'assistant.discard'
    | 'assistant.undo'
    | 'assistant.apply'
    | 'assistant.settings';
  entityId: string;
  data: AssistantAuditData | AssistantReadAuditData;
}

/** Writes the assistant's audit rows. The Postgres adapter writes each row in its own tenant transaction. */
export interface AssistantAudit {
  record(entry: AssistantAuditEntry): Promise<void>;
  /** The newest creations, discards and undos in the camp. Readable by admins and the owner (row-level security). */
  activity(caller: AssistantCaller): Promise<AssistantActivity[]>;
}

export const ASSISTANT_CHAT_RETENTION_DAYS = 30;
/** How many of the open chat's last messages go to the model. */
/** What a removed request is replaced with. The column may not be empty. */
export const REQUEST_REMOVED = '[removed]';
export const ASSISTANT_HISTORY_LIMIT = 6;

export interface ChatSummary {
  id: string;
  title: string;
  createdAt: string;
}

/** A message as saved: what the screen showed. No rows read, and a draft only by its id. */
export type StoredMessage = (
  | { from: 'you'; text: string }
  | { from: 'assistant'; kind: 'answer'; text: string; read: string[] }
  | { from: 'assistant'; kind: 'plan'; draftId: string }
  | { from: 'assistant'; kind: 'change'; draftId: string }
  | { from: 'assistant'; kind: 'refused'; message: string }
) & {
  /** The person's grants when it was saved (access.ts). */
  access?: string[];
};

/** Saved chats, each one person's in one camp. `since` leaves out chats started before it. */
export interface ChatStore {
  list(caller: AssistantCaller, since: Date): Promise<ChatSummary[]>;
  /** Null when the chat is not this person's, is gone, or is too old. */
  messages(caller: AssistantCaller, chatId: string, since: Date): Promise<StoredMessage[] | null>;
  create(caller: AssistantCaller, chat: { id: string; title: string; createdAt: Date }): Promise<void>;
  append(caller: AssistantCaller, chatId: string, messages: StoredMessage[]): Promise<void>;
  remove(caller: AssistantCaller, chatId: string): Promise<boolean>;
  /** The scheduled job: removes every chat started before `before`, in every camp. Returns how many. */
  /** Deletes the caller's own chats started before this. */
  removeExpired(caller: AssistantCaller, before: Date): Promise<number>;
}
