import { describe, expect, it } from 'vitest';
import { holdingPageHtml, holdingRedirectPath, isHoldingPageOn } from './holdingPage';

describe('holding page switch', () => {
  it('is on only for the exact value "on"', () => {
    expect(isHoldingPageOn('on')).toBe(true);
    expect(isHoldingPageOn(undefined)).toBe(false);
    expect(isHoldingPageOn('off')).toBe(false);
    expect(isHoldingPageOn('1')).toBe(false);
    expect(isHoldingPageOn('ON')).toBe(false);
  });

  it('sends every other address to the home address with the notice', () => {
    expect(holdingRedirectPath()).toBe('/?notice=building');
  });

  it('shows no sign-in, no links and no scripts', () => {
    const html = holdingPageHtml();
    expect(html).toContain('Buxa is being built right now');
    expect(html).not.toMatch(/<a\s/i);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/sign-in|login/i);
  });
});
