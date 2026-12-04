import { describe, expect, it } from 'vitest';
import { sessionForm } from '../parse';

// The session form's price per child and age range (issue #459).

function formOf(values: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) {
    form.append(name, value);
  }

  return form;
}

const SESSION = { name: 'Winter camp', description: '', startsOn: '2027-07-05', endsOn: '2027-07-12' };

describe('sessionForm: the price per child (issue #459)', () => {
  it('reads a price in dollars as cents in USD, and a blank price as no price', () => {
    expect(sessionForm(formOf({ ...SESSION, priceAmount: '450.50' }))).toMatchObject({
      ok: true,
      data: { priceMinor: 45050, priceCurrency: 'USD' },
    });
    expect(sessionForm(formOf({ ...SESSION, priceAmount: '  ' }))).toMatchObject({
      ok: true,
      data: { priceMinor: null, priceCurrency: null },
    });
  });

  it('reads the currency the price is in, with no decimal places for yen', () => {
    expect(sessionForm(formOf({ ...SESSION, priceAmount: '4500', priceCurrency: 'jpy' }))).toMatchObject({
      ok: true,
      data: { priceMinor: 4500, priceCurrency: 'JPY' },
    });
  });

  it('refuses a price with more decimal places than the currency has, and names the price field', () => {
    const result = sessionForm(formOf({ ...SESSION, priceAmount: '4.505' }));
    expect(result).toMatchObject({ ok: false });
    expect(JSON.stringify(result)).toContain('priceAmount');
  });
});

describe('sessionForm: the age range (issue #459)', () => {
  it('reads the age range, and a blank end as no limit', () => {
    expect(sessionForm(formOf({ ...SESSION, ageMin: '5', ageMax: '12' }))).toMatchObject({
      ok: true,
      data: { ageMin: 5, ageMax: 12 },
    });
    expect(sessionForm(formOf({ ...SESSION, ageMin: '', ageMax: '12' }))).toMatchObject({
      ok: true,
      data: { ageMin: null, ageMax: 12 },
    });
  });

  it('refuses an age that is not a whole number, and an age range that is backwards', () => {
    expect(JSON.stringify(sessionForm(formOf({ ...SESSION, ageMin: 'five' })))).toContain('ageMin');
    expect(sessionForm(formOf({ ...SESSION, ageMin: '12', ageMax: '5' }))).toMatchObject({ ok: false });
  });
});
