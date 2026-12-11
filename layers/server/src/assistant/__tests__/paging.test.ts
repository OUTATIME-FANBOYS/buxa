import { describe, expect, it } from 'vitest';
import { PAGE_SIZE, filtersOf, pageNote, pageOf, signCursor, verifyCursor, type CursorBinding } from '../paging';
import { buildModelRequest } from '../requestBuilder';

const KEY = 'test-only-cursor-key-0123456789abcdefghijkl';
const OTHER_KEY = 'another-test-only-key-0123456789abcdefghijk';
const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rows = (count: number) => Array.from({ length: count }, (_, i) => ({ id: idOf(i + 1), name: `row ${i + 1}` }));

const binding: CursorBinding = {
  userId: 'user-owner',
  orgId: 'org-1',
  tool: 'sessions.list',
  filters: filtersOf({}),
};
const issue = (b: CursorBinding) => (lastId: string) => signCursor(KEY, b, lastId);

describe('pageOf', () => {
  it('shows the first 25 rows in id order, says more exist, and signs a cursor for the next page', () => {
    const { rows: shown, page } = pageOf(rows(30), null, issue(binding));

    expect(shown).toHaveLength(PAGE_SIZE);
    expect(shown[0]?.id).toBe(idOf(1));
    expect(page).toMatchObject({ shown: 25, more: true, after: null });
    expect(page.nextCursor).toEqual(expect.stringMatching(/\./));
  });

  it('walks every row exactly once, and the last page has no cursor', () => {
    const all = rows(60);
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const parsed = verifyCursor(KEY, cursor, binding);
      expect(parsed.ok).toBe(true);
      const { rows: shown, page } = pageOf(all, parsed.ok ? parsed.after : null, issue(binding));
      seen.push(...shown.map(row => row.id));
      cursor = page.nextCursor ?? undefined;
      pages += 1;
      if (!page.more) {
        expect(page.nextCursor).toBeNull();
      }
    } while (cursor !== undefined);

    expect(pages).toBe(3);
    expect(seen).toEqual(all.map(row => row.id).sort());
  });

  it('keeps the next page the same when a row is added before the cursor', () => {
    const before = rows(30);
    const first = pageOf(before, null, issue(binding));
    const parsed = verifyCursor(KEY, first.page.nextCursor ?? undefined, binding);
    const added = [...before, { id: '00000000-0000-4000-8000-000000000000', name: 'new' }];
    const next = pageOf(added, parsed.ok ? parsed.after : null, issue(binding));

    expect(next.rows.map(row => row.id)).toEqual(
      before
        .map(row => row.id)
        .sort()
        .slice(25),
    );
  });

  it('gives no next cursor when everything fits, and none when no key is configured', () => {
    expect(pageOf(rows(3), null, issue(binding)).page).toMatchObject({ shown: 3, more: false, nextCursor: null });
    expect(pageOf(rows(30), null, null).page).toMatchObject({ more: true, nextCursor: null });
  });
});

describe('verifyCursor: a cursor works only for the call it was made for', () => {
  const sample = pageOf(rows(30), null, issue(binding)).page.nextCursor ?? undefined;

  it('reads a cursor for the same person, camp, tool and filters', () => {
    expect(verifyCursor(KEY, sample, binding)).toEqual({ ok: true, after: idOf(25) });
  });

  it('treats no cursor as the first page', () => {
    expect(verifyCursor(KEY, undefined, binding)).toEqual({ ok: true, after: null });
  });

  it('refuses another person, another camp, another tool, and other filters', () => {
    expect(verifyCursor(KEY, sample, { ...binding, userId: 'user-admin' })).toEqual({ ok: false });
    expect(verifyCursor(KEY, sample, { ...binding, orgId: 'org-2' })).toEqual({ ok: false });
    expect(verifyCursor(KEY, sample, { ...binding, tool: 'classes.list' })).toEqual({ ok: false });
    expect(verifyCursor(KEY, sample, { ...binding, filters: filtersOf({ sessionId: 'x' }) })).toEqual({ ok: false });
  });

  it('refuses a cursor whose payload was changed, even with the signature kept', () => {
    const [body, signature] = (sample ?? '').split('.');
    const claim = JSON.parse(Buffer.from(body ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
    const forged = Buffer.from(JSON.stringify({ ...claim, userId: 'user-admin' })).toString('base64url');

    expect(verifyCursor(KEY, `${forged}.${signature}`, binding)).toEqual({ ok: false });
  });

  it('refuses a cursor signed with another key, or unsigned, or with no key configured', () => {
    const otherKey = signCursor(OTHER_KEY, binding, idOf(25));
    const unsigned = Buffer.from(JSON.stringify({ ...binding, after: idOf(25) })).toString('base64url');

    expect(verifyCursor(KEY, otherKey, binding)).toEqual({ ok: false });
    expect(verifyCursor(KEY, unsigned, binding)).toEqual({ ok: false });
    expect(verifyCursor(undefined, sample, binding)).toEqual({ ok: false });
  });

  it('refuses anything that is not a cursor, without guessing', () => {
    expect(verifyCursor(KEY, 'not-a-cursor', binding)).toEqual({ ok: false });
    expect(verifyCursor(KEY, 42, binding)).toEqual({ ok: false });
  });
});

describe('filtersOf', () => {
  it('gives the same hash for the same filters in any key order, and a different one for different filters', () => {
    expect(filtersOf({ a: 1, b: 'x' })).toBe(filtersOf({ b: 'x', a: 1 }));
    expect(filtersOf({ sessionId: 'a' })).not.toBe(filtersOf({ sessionId: 'b' }));
  });
});

describe('the note the model reads with a page', () => {
  it('says more exist and how to get them, and never gives a total', () => {
    const { page } = pageOf(rows(30), null, issue(binding));
    const note = pageNote(page);

    expect(note).toContain('Showing 25 results; more exist');
    expect(note).toContain(page.nextCursor ?? '');
    expect(note).not.toMatch(/of 30|total/i);
  });

  it('says to narrow the search when no cursor can be issued', () => {
    expect(pageNote(pageOf(rows(30), null, null).page)).toBe(
      'Showing 25 results; more exist. Ask the person to narrow the search.',
    );
  });

  it('reaches the model with each result, and a single page is marked as all of them', () => {
    const { rows: shown, page } = pageOf(rows(2), null, issue(binding));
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
