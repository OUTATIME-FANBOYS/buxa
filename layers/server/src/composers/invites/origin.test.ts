import { describe, expect, it } from 'vitest';
import { originFrom } from './origin';

const sent = new Headers({
  host: 'app.example.test',
  'x-forwarded-host': 'other.example.test',
  'x-forwarded-proto': 'https',
});

describe('originFrom', () => {
  it('builds links from APP_URL when it is set', () => {
    expect(originFrom(sent, 'https://base.example.test/path')).toBe('https://base.example.test');
  });

  it('never takes the host from a forwarded header', () => {
    expect(originFrom(sent, undefined)).toBe('https://app.example.test');
  });
});
