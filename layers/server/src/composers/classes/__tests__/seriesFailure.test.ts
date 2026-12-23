import { describe, expect, it } from 'vitest';
import { seriesFailure } from '../seriesFailure';

describe('seriesFailure', () => {
  it('names an age refusal on the age fields', () => {
    expect(seriesFailure({ reason: 'class_ages_outside_session', message: 'Ages.' })).toMatchObject({
      status: 'error',
      fieldErrors: { ageRange: 'Ages.' },
    });
  });

  it('leaves any other refusal as the form message', () => {
    expect(seriesFailure({ reason: 'class_clash', message: 'Clash.' })).toEqual({ status: 'error', message: 'Clash.' });
  });
});
