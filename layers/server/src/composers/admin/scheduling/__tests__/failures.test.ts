import { describe, expect, it } from 'vitest';
import { failure, success } from '@buxa/shared';
import { bookingInvalid, bookingRefusal } from '../failures';
import { badRequest, forbidden } from '../../../../shared/http/errors';

describe('bookingInvalid: a form problem keeps its field errors', () => {
  it('passes the message and the field errors through', () => {
    expect(
      bookingInvalid(failure('Check the highlighted fields.', { startsAt: 'Enter a valid date and time.' })),
    ).toEqual({
      status: 'error',
      message: 'Check the highlighted fields.',
      fieldErrors: { startsAt: 'Enter a valid date and time.' },
    });
  });

  it('falls back to a plain message for a state that is not an error', () => {
    expect(bookingInvalid(success('done'))).toEqual({ status: 'error', message: 'Could not save the booking.' });
  });
});

describe('bookingRefusal: only expected errors reach the form', () => {
  it('shows a role refusal as the form message', () => {
    expect(bookingRefusal(forbidden('Not allowed'))).toEqual({ status: 'error', message: 'Your role cannot do this.' });
  });

  it('shows a 400 message from the service', () => {
    expect(bookingRefusal(badRequest('The end must be after the start.'))).toEqual({
      status: 'error',
      message: 'The end must be after the start.',
    });
  });

  it('rethrows an unexpected error for the error boundary', () => {
    expect(() => bookingRefusal(new Error('database down'))).toThrow('database down');
  });
});
