import type { CorrectVisitRefusal } from './types';

/** The plain-words message for a refused correction. The server decides; this only words the answer. */
const CORRECTION_MESSAGES: Readonly<Record<CorrectVisitRefusal, string>> = {
  reason_required: 'Write a reason for the correction.',
  reason_too_long: 'The reason is 500 characters or fewer.',
  invalid_time: 'Enter a valid check-in and check-out time.',
  check_out_before_check_in: 'Check-out must be after check-in.',
  in_future: 'A time cannot be in the future.',
  not_found: 'This visit is no longer in the camp. Refresh the log and try again.',
  still_open: 'This visit is still open. Check the camper out first, then correct the times.',
};

export function correctionRefusalMessage(reason: CorrectVisitRefusal): string {
  return CORRECTION_MESSAGES[reason];
}

/**
 * The camp's wall-clock time for an instant, as the value a datetime-local input shows ("YYYY-MM-DDTHH:MM"). It is read in the
 * camp's zone, never the browser's, so the form and the server agree on the time. parseCampLocal (@buxa/domain) reads it back.
 */
export function campLocalInput(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find(p => p.type === type)?.value ?? '';

  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}
