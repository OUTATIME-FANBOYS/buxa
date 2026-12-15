import { describe, expect, it } from 'vitest';
import { campZoneLabel, guardianTimeFormatter } from './clock';

/*
 * A session that starts at 13:00 camp time must read 13:00 on the guardian pages, whatever zone the browser is in. The guardian
 * formatter takes the camp's zone and nothing from the browser, so these checks run in any zone. 13:00 in Sydney (AEDT, UTC+11 in
 * summer) is 02:00 UTC; 13:00 in Los Angeles (PST, UTC-8 in winter) is 21:00 UTC the same day.
 */
describe('guardian times are shown in the camp time zone', () => {
  it('shows a 13:00 Sydney session as 13:00 (24-hour)', () => {
    const format = guardianTimeFormatter('Australia/Sydney', '24h');

    expect(format('2027-01-04T02:00:00Z')).toContain('13:00');
  });

  it('shows a 13:00 Los Angeles session as 13:00 (24-hour), even though it is a different UTC hour', () => {
    const format = guardianTimeFormatter('America/Los_Angeles', '24h');

    expect(format('2027-01-04T21:00:00Z')).toContain('13:00');
  });

  it('uses the 12-hour clock when the person chose it', () => {
    const format = guardianTimeFormatter('Australia/Sydney', '12h');

    expect(format('2027-01-04T02:00:00Z')).toMatch(/1:00\s?PM/i);
  });

  it('labels the camp zone with its own short name', () => {
    const label = campZoneLabel('America/Los_Angeles', new Date('2027-01-04T12:00:00Z'));

    expect(label).toMatch(/PST/);
  });
});
