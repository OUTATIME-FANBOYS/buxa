import { describe, expect, it } from 'vitest';
import { CHECK_IN_TABS, resolveCheckInTab } from '../checkInTabs';

describe('CHECK_IN_TABS', () => {
  it('has Scan or find first, then Email/Phone, then the check-in link placeholder', () => {
    expect(CHECK_IN_TABS).toEqual(['scan', 'family', 'link']);
  });
});

describe('resolveCheckInTab', () => {
  it('opens the tab the URL names when it exists', () => {
    expect(resolveCheckInTab('family')).toBe('family');
    expect(resolveCheckInTab('scan')).toBe('scan');
  });

  it('falls back to Scan or find when the tab is missing, unknown or repeated', () => {
    expect(resolveCheckInTab(undefined)).toBe('scan');
    expect(resolveCheckInTab('nope')).toBe('scan');
    expect(resolveCheckInTab(['family', 'scan'])).toBe('scan');
    expect(resolveCheckInTab('phones')).toBe('scan');
  });
});
