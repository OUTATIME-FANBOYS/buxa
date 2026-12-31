import { describe, expect, it } from 'vitest';
import {
  HOLDING_MESSAGES,
  holdingPageHtml,
  holdingRedirectPath,
  isHoldingPageOn,
  pickHoldingMessage,
} from './holdingPage';

describe('holding page switch', () => {
  it('is on only for the exact value "on"', () => {
    expect(isHoldingPageOn('on')).toBe(true);
    expect(isHoldingPageOn(undefined)).toBe(false);
    expect(isHoldingPageOn('off')).toBe(false);
    expect(isHoldingPageOn('1')).toBe(false);
    expect(isHoldingPageOn('ON')).toBe(false);
  });

  it('stays on in production unless the value is exactly "off"', () => {
    for (const value of [undefined, '', 'on', 'On', 'OFF', 'off ', '0']) {
      expect(isHoldingPageOn(value, 'production')).toBe(true);
    }
    expect(isHoldingPageOn('off', 'production')).toBe(false);
    expect(isHoldingPageOn(undefined, 'preview')).toBe(false);
  });

  it('sends every other address to the home address with the notice', () => {
    expect(holdingRedirectPath()).toBe('/?notice=building');
  });
});

describe('holding page message', () => {
  it('picks one of the variants for each visit', () => {
    expect(pickHoldingMessage(() => 0)).toBe(HOLDING_MESSAGES[0]);
    expect(pickHoldingMessage(() => 0.999)).toBe(HOLDING_MESSAGES[HOLDING_MESSAGES.length - 1]);
    for (const message of HOLDING_MESSAGES) {
      expect(message).toContain('forged');
    }
  });

  it('shows the chosen headline, the Buxa mark, and no sign-in, links or scripts', () => {
    const html = holdingPageHtml(HOLDING_MESSAGES[1]);
    expect(html).toContain(HOLDING_MESSAGES[1]);
    expect(html).toContain('<svg');
    expect(html).not.toContain('We are building');
    expect(html).not.toMatch(/<a\s/i);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/sign-in|login/i);
  });

  it('escapes the headline', () => {
    expect(holdingPageHtml('<b>x</b>')).not.toContain('<b>x</b>');
  });
});
