import { describe, expect, it } from 'vitest';
import { PAGE_SIZE, encodeCursor, pageNote, pageOf, parseCursor } from '../paging';
import { buildModelRequest } from '../requestBuilder';

const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: idOf(count - i), name: `row ${count - i}` }));

describe('pageOf', () => {
  it('shows the first 25 rows in id order, says more exist, and gives a cursor for the next page', () => {
    const { rows: shown, page } = pageOf(rows(30), null);

    expect(shown).toHaveLength(PAGE_SIZE);
    expect(shown[0]?.id).toBe(idOf(1));
    expect(page).toMatchObject({ shown: 25, more: true, after: null });
    expect(page.nextCursor).not.toBeNull();
  });

  it('walks every row exactly once, and the last page has no cursor', () => {
    const all = rows(60);
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const parsed = parseCursor(cursor ?? undefined);
      expect(parsed.ok).toBe(true);
      const { rows: shown, page } = pageOf(all, parsed.ok ? parsed.after : null);
      seen.push(...shown.map(row => row.id));
      cursor = page.nextCursor;
      pages += 1;
      if (!page.more) {
        expect(page.nextCursor).toBeNull();
      }
    } while (cursor !== null);

    expect(pages).toBe(3);
    expect(seen).toEqual(all.map(row => row.id).sort());
  });

  it('stays the same when a row is added before the cursor: the next page does not repeat or skip', () => {
    const before = rows(30);
    const first = pageOf(before, null);
    const cursor = first.page.nextCursor;
    const parsed = parseCursor(cursor ?? undefined);
    const added = [...before, { id: '00000000-0000-4000-8000-000000000000', name: 'new' }];
    const next = pageOf(added, parsed.ok ? parsed.after : null);

    expect(next.rows.map(row => row.id)).toEqual(
      before
        .map(row => row.id)
        .sort()
        .slice(25),
    );
  });

  it('gives no next cursor and no more when everything fits', () => {
    const { page } = pageOf(rows(3), null);

    expect(page).toMatchObject({ shown: 3, more: false, nextCursor: null });
  });
});

describe('parseCursor', () => {
  it('reads a cursor we issued, and treats no cursor as the first page', () => {
    expect(parseCursor(undefined)).toEqual({ ok: true, after: null });
    expect(parseCursor(encodeCursor(idOf(7)))).toEqual({ ok: true, after: idOf(7) });
  });

  it('refuses anything that is not one of our cursors, without guessing', () => {
    expect(parseCursor('not-a-cursor')).toEqual({ ok: false });
    expect(parseCursor(42)).toEqual({ ok: false });
    expect(parseCursor(Buffer.from('{"after":"drop table"}').toString('base64url'))).toEqual({ ok: false });
  });
});

describe('the note the model reads with a page', () => {
  it('says more exist and how to get them, and never gives a total', () => {
    const { page } = pageOf(rows(30), null);
    const note = pageNote(page);

    expect(note).toContain('Showing 25 results; more exist');
    expect(note).toContain(page.nextCursor ?? '');
    expect(note).not.toMatch(/of 30|total/i);
  });

  it('reaches the model with each result, and the first page is marked as all of them when it is the only page', () => {
    const { rows: shown, page } = pageOf(rows(2), null);
    const request = buildModelRequest({
      request: 'list sessions',
      results: [{ tool: 'sessions.list', raw: shown, page }],
    });

    expect(request.results[0]).toMatchObject({
      tool: 'sessions.list',
      note: 'Showing 2 results. That is all of them.',
      nextCursor: null,
    });
  });
});
