import { describe, expect, it } from 'vitest';
import {
  createWaiverVersion,
  currentWaiverVersion,
  editWaiverVersion,
  nextWaiverVersion,
  recordWaiverSignature,
  validateWaiverDraft,
  WaiverImmutableError,
  type WaiverVersion,
} from './waivers';

const ORG = '11111111-1111-4111-8111-111111111111';
const PERSON = '22222222-2222-4222-8222-222222222222';
const CAMPER = '33333333-3333-4333-8333-333333333333';
const USER = '44444444-4444-4444-8444-444444444444';

const published = (version: number, body = `Text ${version}`): WaiverVersion => ({
  id: `00000000-0000-4000-8000-00000000000${version}`,
  orgId: ORG,
  title: 'Camp waiver',
  body,
  version,
  createdAt: '2026-01-01T00:00:00.000Z',
  immutable: true,
});

describe('validateWaiverDraft', () => {
  it('trims the title and body', () => {
    expect(validateWaiverDraft({ title: '  Waiver  ', body: ' Text ' })).toEqual({ title: 'Waiver', body: 'Text' });
  });

  it('refuses an empty title or body', () => {
    expect(() => validateWaiverDraft({ title: ' ', body: 'x' })).toThrow(/title/);
    expect(() => validateWaiverDraft({ title: 'x', body: '' })).toThrow(/body/);
  });
});

describe('createWaiverVersion', () => {
  it('makes the first version 1 and leaves the input list unchanged', () => {
    const previous: WaiverVersion[] = [];
    const next = createWaiverVersion(previous, { title: 'Waiver', body: 'Text' }, ORG);

    expect(next).toEqual({ orgId: ORG, title: 'Waiver', body: 'Text', version: 1 });
    expect(previous).toEqual([]);
  });

  it('adds the next number after the highest one, and never edits an earlier version', () => {
    const v1 = published(1);
    const v2 = published(2);
    const previous = [v2, v1];
    const before = JSON.stringify(previous);

    const next = createWaiverVersion(previous, { title: 'Waiver', body: 'Changed text' }, ORG);

    expect(next.version).toBe(3);
    expect(next.body).toBe('Changed text');
    expect(JSON.stringify(previous)).toBe(before);
  });

  it('uses the highest number, not the count, when numbers have gaps', () => {
    expect(nextWaiverVersion([published(1), published(5)])).toBe(6);
  });
});

describe('editWaiverVersion', () => {
  it('refuses any change to a stored version', () => {
    expect(() => editWaiverVersion(published(1))).toThrow(WaiverImmutableError);
    expect(() => editWaiverVersion(published(1))).toThrow(/Publish a new version/);
  });
});

describe('currentWaiverVersion', () => {
  it('is the highest version, or null when none is published', () => {
    expect(currentWaiverVersion([])).toBeNull();
    expect(currentWaiverVersion([published(1), published(3), published(2)])?.version).toBe(3);
  });
});

describe('recordWaiverSignature', () => {
  it('keeps the version, the time and the signer, and the earlier signature stays on its version', () => {
    const v1 = published(1);
    const signature = recordWaiverSignature({
      version: v1,
      camperPersonId: CAMPER,
      signerPersonId: PERSON,
      signerUserId: USER,
      signerName: '  Ada Guardian ',
      signedAt: '2026-02-01T09:00:00.000Z',
    });

    expect(signature).toEqual({
      waiverVersionId: v1.id,
      version: 1,
      camperPersonId: CAMPER,
      signerPersonId: PERSON,
      signerUserId: USER,
      signerName: 'Ada Guardian',
      signedAt: '2026-02-01T09:00:00.000Z',
    });

    // A later version does not change what was signed: the record still names version 1.
    const v2 = published(2, 'Changed');
    expect(createWaiverVersion([v1], { title: v2.title, body: v2.body }, ORG).version).toBe(2);
    expect(signature.waiverVersionId).toBe(v1.id);
    expect(signature.version).toBe(1);
  });

  it('refuses a signature with no signer name', () => {
    expect(() =>
      recordWaiverSignature({
        version: published(1),
        camperPersonId: CAMPER,
        signerPersonId: PERSON,
        signerUserId: USER,
        signerName: '   ',
        signedAt: '2026-02-01T09:00:00.000Z',
      }),
    ).toThrow(/signer name/);
  });
});
