import { describe, expect, it } from 'vitest';
import { CHECK_IN_TABS, resolveCheckInTab } from '../checkInTabs';

describe('CHECK_IN_TABS', () => {
  it('has Scan or find first, then family by email or phone, and no check-in link yet', () => {
    expect(CHECK_IN_TABS).toEqual(['scan', 'family']);
  });
});

describe('resolveCheckInTab', () => {
  it('opens the tab the URL names when it exists', () => {
    expect(resolveCheckInTab('family')).toBe('family');
    expect(resolveCheckInTab('scan')).toBe('scan');
  });

  it('falls back to Scan or find when the tab is missing, unknown, repeated or the retired link', () => {
    expect(resolveCheckInTab(undefined)).toBe('scan');
    expect(resolveCheckInTab('nope')).toBe('scan');
    expect(resolveCheckInTab(['family', 'scan'])).toBe('scan');
    expect(resolveCheckInTab('link')).toBe('scan');
    expect(resolveCheckInTab('phones')).toBe('scan');
  });
});
