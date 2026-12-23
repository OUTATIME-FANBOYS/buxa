import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Paging for the assistant's read tools. A page is at most PAGE_SIZE rows (a tool may set its own), ordered by id. The cursor after a page is the id of its
 * last row, signed with HMAC-SHA256 under ASSISTANT_CURSOR_KEY and bound to the person, the camp, the tool and a hash of the filters.
 * A cursor works only for the call it was made for: another person, camp, tool or filter set is refused, and a cursor without a valid
 * signature is refused. Ordering by id (not by offset) keeps the next page the same when rows are added or removed between calls.
 */

export const PAGE_SIZE = 25;

export interface PageInfo {
  /** How many rows this page holds. */
  shown: number;
  /** True when more rows exist after this page. No total is given: a count could reveal records the person cannot see. */
  more: boolean;
  /** The signed cursor for the next page, or null: on the last page, or when no cursor key is configured. */
  nextCursor: string | null;
  /** The id this page starts after, or null for the first page. Recorded in the audit row. */
  after: string | null;
}

/** A cursor the person or the model sent back: `after` is null for the first page, or the id the page starts after. */
type ParsedCursor = { ok: true; after: string | null } | { ok: false };

/** The call a cursor is bound to. A cursor from one call does not work for any other. */
export interface CursorBinding {
  userId: string;
  orgId: string;
  tool: string;
  /** `filtersOf` the tool's arguments, without the cursor. */
  filters: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The arguments as canonical JSON (keys sorted), hashed. The same filters always give the same hash. */
export function filtersOf(args: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalJson(args)).digest('hex');
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const keys = Object.keys(value).sort();

    return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }

  return JSON.stringify(value) ?? 'null';
}

function macOf(key: string, body: string): string {
  return createHmac('sha256', key).update(body).digest('base64url');
}

/** Issues a signed cursor: `<payload>.<signature>`, where the payload is the binding and the id the page ends on. */
export function signCursor(key: string, binding: CursorBinding, after: string): string {
  const body = Buffer.from(JSON.stringify({ ...binding, after }), 'utf8').toString('base64url');

  return `${body}.${macOf(key, body)}`;
}

/**
 * Reads a cursor the person or the model sent back. No cursor is the first page. Anything else must carry a valid signature under
 * `key`, decode to a binding equal to this call, and name a row id. Otherwise it is refused, and nothing is guessed at.
 */
export function verifyCursor(key: string | undefined, text: unknown, binding: CursorBinding): ParsedCursor {
  if (text === undefined || text === null || text === '') {
    return { ok: true, after: null };
  }
  if (!key || typeof text !== 'string') {
    return { ok: false };
  }
  const dot = text.lastIndexOf('.');
  if (dot <= 0) {
    return { ok: false };
  }
  const body = text.slice(0, dot);
  const expected = Buffer.from(macOf(key, body));
  const given = Buffer.from(text.slice(dot + 1));
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { ok: false };
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false };
  }
  if (typeof decoded !== 'object' || decoded === null) {
    return { ok: false };
  }
  const claim = decoded as Record<string, unknown>;
  const bound =
    claim.userId === binding.userId &&
    claim.orgId === binding.orgId &&
    claim.tool === binding.tool &&
    claim.filters === binding.filters;
  if (!bound || typeof claim.after !== 'string' || !UUID.test(claim.after)) {
    return { ok: false };
  }

  return { ok: true, after: claim.after };
}

/**
 * Cuts one page from a tool's rows: those after the cursor, in id order, at most PAGE_SIZE. `issue` signs the cursor for the next page
 * (null when no key is configured, so no next page can be given).
 */
export function pageOf<T extends { id?: unknown }>(
  rows: readonly T[],
  after: string | null,
  issue: ((lastId: string) => string) | null,
  size: number = PAGE_SIZE,
): { rows: T[]; page: PageInfo } {
  const key = (row: T) => (typeof row.id === 'string' ? row.id : '');
  const ordered = [...rows].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  const remaining = after === null ? ordered : ordered.filter(row => key(row) > after);
  const shown = remaining.slice(0, size);
  const more = remaining.length > size;
  const last = shown[shown.length - 1];
  const nextCursor = more && last && issue ? issue(key(last)) : null;

  return { rows: shown, page: { shown: shown.length, more, nextCursor, after } };
}

/** The note the model reads with a page. It says whether more exists and how to get it, and never gives a count. */
export function pageNote(page: PageInfo): string {
  if (!page.more) {
    return `Showing ${page.shown} result${page.shown === 1 ? '' : 's'}. That is all of them.`;
  }
  if (page.nextCursor === null) {
    return `Showing ${page.shown} results; more exist. Ask the person to narrow the search.`;
  }

  return `Showing ${page.shown} results; more exist. Ask the person to narrow the search, or pass cursor "${page.nextCursor}" to see the next page.`;
}
