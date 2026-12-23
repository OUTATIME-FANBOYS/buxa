import { describe, expect, it } from 'vitest';
import { activityCsv } from './activityCsv';
import { activityView } from './activityRow';

const clock = { timeZone: 'America/Toronto', clockFormat: '12h' as const };
const now = new Date('2026-12-23T15:00:00Z');
const row = {
  at: '2026-12-23T14:20:00Z',
  person: 'Test User',
  tool: 'session.propose',
  action: 'assistant.propose',
  result: 'proposed',
  subject: 'Art Session',
};

describe('activity rows', () => {
  it('writes a title, camp time and status', () => {
    const [today, earlier] = activityView([row, { ...row, at: '2026-12-22T03:00:00Z' }], clock, now);

    expect(today).toMatchObject({
      title: 'Proposed a new session: Art Session',
      area: 'Sessions',
      status: { label: 'Waiting', tone: 'warning' },
    });
    expect(today?.when).toMatch(/^Today 9:20/);
    expect(earlier?.when).toMatch(/^Mon /);
  });

  it('keeps a name that looks like a formula as text in the CSV file', () => {
    const csv = activityCsv(activityView([{ ...row, person: '=HYPERLINK("x")' }], clock, now));

    expect(csv).toContain("'=HYPERLINK");
    expect(csv.split('\r\n')[0]).toBe('﻿Time (UTC),Person,What happened,Area,Result');
  });
});
