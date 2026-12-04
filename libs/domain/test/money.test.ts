import { describe, expect, it } from 'vitest';
import { formatMoney, minorToInput, parseMoney } from '../src';

describe('parseMoney', () => {
  it('reads whole and decimal amounts as minor units, with no float error', () => {
    expect(parseMoney('45', 'USD')).toEqual({ ok: true, minor: 4500 });
    expect(parseMoney('45.5', 'USD')).toEqual({ ok: true, minor: 4550 });
    expect(parseMoney('0.10', 'USD')).toEqual({ ok: true, minor: 10 });
    // 0.1 + 0.2 style inputs: the text is read digit by digit, so 19.99 is exactly 1999 cents.
    expect(parseMoney('19.99', 'USD')).toEqual({ ok: true, minor: 1999 });
    expect(parseMoney('1,234.50', 'USD')).toEqual({ ok: true, minor: 123450 });
  });

  it('refuses extra decimal places instead of rounding them', () => {
    expect(parseMoney('12.345', 'USD')).toEqual({ ok: false, reason: 'precision' });
    expect(parseMoney('12.5', 'JPY')).toEqual({ ok: false, reason: 'precision' });
  });

  it('accepts trailing zeros beyond the currency places, because they change nothing', () => {
    expect(parseMoney('12.500', 'USD')).toEqual({ ok: true, minor: 1250 });
    expect(parseMoney('1200.000', 'JPY')).toEqual({ ok: true, minor: 1200 });
  });

  it('uses the currency exponent: yen has no minor unit, dinar has three', () => {
    expect(parseMoney('1200', 'JPY')).toEqual({ ok: true, minor: 1200 });
    expect(parseMoney('12.345', 'KWD')).toEqual({ ok: true, minor: 12345 });
  });

  it('refuses text that is not a plain positive amount, and amounts above the stored maximum', () => {
    for (const bad of ['', '-5', 'abc', '1.2.3', '5e2', '.5']) {
      expect(parseMoney(bad, 'USD').ok, bad).toBe(false);
    }
    expect(parseMoney('999999999.99', 'USD')).toEqual({ ok: true, minor: 99_999_999_999 });
    expect(parseMoney('1000000000.00', 'USD')).toEqual({ ok: false, reason: 'range' });
  });
});

describe('formatMoney', () => {
  it('shows two places for dollars and none for yen, with thousands separators', () => {
    expect(formatMoney(4500, 'USD')).toBe('$45.00');
    expect(formatMoney(123450, 'USD')).toBe('$1,234.50');
    expect(formatMoney(5, 'USD')).toBe('$0.05');
    expect(formatMoney(1235, 'JPY')).toBe('¥1,235');
    expect(formatMoney(12345, 'KWD')).toBe('KWD12.345');
  });

  it('round-trips with parseMoney for every amount in a sample, without drift', () => {
    for (const minor of [0, 1, 9, 10, 99, 100, 1999, 123456, 99_999_999_999]) {
      const shown = formatMoney(minor, 'USD').replace(/[$,]/g, '');
      expect(parseMoney(shown, 'USD'), shown).toEqual({ ok: true, minor });
    }
  });

  it('refuses a value that is not a whole number of minor units', () => {
    expect(() => formatMoney(12.5, 'USD')).toThrow(RangeError);
  });
});

describe('minorToInput', () => {
  it('writes the amount the form starts with, and round-trips through parseMoney', () => {
    expect(minorToInput(4500, 'USD')).toBe('45.00');
    expect(minorToInput(5, 'USD')).toBe('0.05');
    expect(minorToInput(1235, 'JPY')).toBe('1235');
    for (const minor of [0, 7, 1999, 123456]) {
      expect(parseMoney(minorToInput(minor, 'USD'), 'USD')).toEqual({ ok: true, minor });
    }
  });
});
