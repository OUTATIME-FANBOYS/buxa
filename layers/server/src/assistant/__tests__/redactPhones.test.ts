import { describe, expect, it } from 'vitest';
import { redactPhones } from '../redactPhones';

describe('phone redaction', () => {
  it.each([
    '0412 345 678',
    '0412345678',
    '0412-345-678',
    '(02) 9123 4567',
    '02 9123 4567',
    '+61 412 345 678',
    '+61 (0)412 345 678',
    '+1 555 0100',
    '+14155550100',
    '(415) 555-0100',
    '415.555.0100',
    '1-800-555-0199',
    '555-0100',
    '9123 4567',
    '01 23 45 67 89',
    '01.23.45.67.89',
    '020 7946 0958',
    '+44 20 7946 0958',
    '61 412 345 678',
  ])('removes %s', phone => {
    expect(redactPhones(`ring ${phone} today`)).toBe('ring [phone removed] today');
  });

  it.each([
    '2027-07-05 to 2027-07-16',
    '05/07/2027 and 5-7-2027 and 05.07.27',
    '2027 07 05',
    '2027-07-05T09:00:00.000+10:00',
    '09:00-10:00, 0900-1000 and 09.00 - 10.00',
    'ages 6-9, 12 places, rooms 101 and 102',
    'ages 6 7 8 9 10 11 12',
    'the 2027-2028 season',
    'July 2027 100 places',
    'id 12345678-1234-1234-1234-123456789012',
    'room B1234567',
  ])('keeps %s', text => {
    expect(redactPhones(text)).toBe(text);
  });

  it('leaves the numbers around a phone number alone', () => {
    expect(redactPhones('ages 8-12, call 0412 345 678 12 places')).toBe('ages 8-12, call [phone removed] 12 places');
    expect(redactPhones('12 0412345678 from 09:00')).toBe('12 [phone removed] from 09:00');
    expect(redactPhones('on 2027-07-05 0412 345 678')).toBe('on 2027-07-05 [phone removed]');
  });
});
