import type { Actor } from '@buxa/domain';

/** A draft can be confirmed for this long after it is made, and no longer (docs/specs/agents.md; decided default). */
export const ASSISTANT_DRAFT_TTL_MS = 30 * 60 * 1000;

export const ASSISTANT_DISABLED_MESSAGE =
  'The camp assistant is turned off for this camp. The camp owner can turn it on in the camp settings.';

export const ASSISTANT_FORBIDDEN_MESSAGE = 'Your role cannot do this';

export const DRAFT_STATUSES = ['pending', 'confirmed', 'changed', 'refused', 'expired'] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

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
  find(caller: AssistantCaller, draftId: string): Promise<DraftRecord | null>;
  transition(caller: AssistantCaller, draftId: string, from: DraftStatus, patch: DraftPatch): Promise<boolean>;
}

/** The camp's kill switch. Read by everyone in the camp; written only by the owner (the service and a database trigger both check). */
export interface KillSwitchStore {
  isEnabled(caller: AssistantCaller): Promise<boolean>;
  setEnabled(caller: AssistantCaller, enabled: boolean): Promise<void>;
}

export type AssistantDecision = 'confirmed' | 'changed' | 'refused';

export interface AssistantAuditData {
  /** Always `camp_assistant`. The person is the row's actor; this says the assistant did the work for them. */
  via: 'camp_assistant';
  request: string;
  tool: string | null;
  draft: { args: Record<string, unknown>; current: unknown; next: unknown } | null;
  decision: AssistantDecision;
  reason: string | null;
  result: string | null;
  enabled?: boolean;
}

/** One read tool call: the record ids it returned and the field names it dropped. Never a value, never the request text. */
export interface AssistantReadAuditData {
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
  action: 'assistant.confirm' | 'assistant.change' | 'assistant.refuse' | 'assistant.kill_switch' | 'assistant.read';
  entityId: string;
  data: AssistantAuditData | AssistantReadAuditData;
}

/** Writes the assistant's audit rows. The Postgres adapter writes each row in its own tenant transaction. */
export interface AssistantAudit {
  record(entry: AssistantAuditEntry): Promise<void>;
}
