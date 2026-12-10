/**
 * Paging for the assistant's read tools. A page is at most PAGE_SIZE rows, ordered by id, and the cursor is the id of the last row
 * shown, encoded so the person and the model treat it as opaque. Ordering by id (not by offset) keeps the next page the same when
 * rows are added or removed between calls.
 */

export const PAGE_SIZE = 25;

export interface PageInfo {
  /** How many rows this page holds. */
  shown: number;
  /** True when more rows exist after this page. No total is given: a count could reveal records the person cannot see. */
  more: boolean;
  /** The cursor for the next page, or null on the last page. */
  nextCursor: string | null;
  /** The cursor this page started after, or null for the first page. Recorded in the audit row. */
  after: string | null;
}

/** A cursor the person or the model sent back: `after` is null for the first page, or the id the page starts after. */
export type ParsedCursor = { ok: true; after: string | null } | { ok: false };

export function encodeCursor(id: string): string {
  return Buffer.from(JSON.stringify({ after: id }), 'utf8').toString('base64url');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads a cursor the model or the person sent back. Anything that is not one of ours is 'invalid', never guessed at. */
export function parseCursor(value: unknown): ParsedCursor {
  if (value === undefined || value === null || value === '') {
    return { ok: true, after: null };
  }
  if (typeof value !== 'string') {
    return { ok: false };
  }
  try {
    const decoded: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (typeof decoded === 'object' && decoded !== null && 'after' in decoded) {
      const { after } = decoded;
      if (typeof after === 'string' && UUID.test(after)) {
        return { ok: true, after };
      }
    }
  } catch {
    return { ok: false };
  }

  return { ok: false };
}

/** Cuts one page from a tool's rows: those after the cursor, in id order, at most PAGE_SIZE of them. */
export function pageOf<T extends { id?: unknown }>(
  rows: readonly T[],
  after: string | null,
): { rows: T[]; page: PageInfo } {
  const key = (row: T) => (typeof row.id === 'string' ? row.id : '');
  const ordered = [...rows].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  const remaining = after === null ? ordered : ordered.filter(row => key(row) > after);
  const shown = remaining.slice(0, PAGE_SIZE);
  const more = remaining.length > PAGE_SIZE;
  const last = shown[shown.length - 1];
  const nextCursor = more && last ? encodeCursor(key(last)) : null;

  return { rows: shown, page: { shown: shown.length, more, nextCursor, after } };
}

/** The note the model reads with a page. It says whether more exists and how to get it, and never gives a count. */
export function pageNote(page: PageInfo): string {
  if (!page.more) {
    return `Showing ${page.shown} result${page.shown === 1 ? '' : 's'}. That is all of them.`;
  }

  return `Showing ${page.shown} results; more exist. Ask the person to narrow the search, or pass cursor "${page.nextCursor}" to see the next page.`;
}
