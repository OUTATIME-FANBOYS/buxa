'use client';

import { useEffect } from 'react';
import { attendanceDisplayName, EMPTY_DRAFT, formatCampTime, type OnSiteRowView, type PersonCard } from '@buxa/shared';
import type { ClockFormat } from '@buxa/domain';
import { CONFIRM_MS, useCheckOut } from '@buxa/middleware/hooks/hooks';
import * as attendance from '@/actions/attendance';
import { Notice } from '@/components/components';
import { CheckOutPanel } from './CheckOutPanel';
import { PersonCardView } from './PersonCardView';

interface Props {
  card: PersonCard;
  /** The arrival time of the person on site, from the card's on-site entry. */
  since: string;
  timeZone: string;
  clockFormat: ClockFormat;
  canOverride: boolean;
  onClear: () => void;
}

/**
 * A scanned person who is already on site: the same check-out form as the On-site list (a child chooses who collects them, an
 * admin may override with a reason). The server decides every check-out; this component only sends the choice it was given.
 * Render it with a `key` per person, so one person's draft never carries over to the next scan.
 */
export function ScanCheckOut({ card, since, timeZone, clockFormat, canOverride, onClear }: Props) {
  const personId = card.person.id;
  const { state, open, patch, submit } = useCheckOut(personId, attendance);

  // The hook starts closed; a scanned person's check-out is open as soon as the result shows.
  useEffect(() => {
    open();
  }, [open]);

  // After a check-out the confirmation stays for a moment, then the screen clears for the next person, as a check-in does.
  useEffect(() => {
    if (state.phase !== 'done') {
      return undefined;
    }
    const timer = window.setTimeout(onClear, CONFIRM_MS);

    return () => window.clearTimeout(timer);
  }, [state.phase, onClear]);

  const name = attendanceDisplayName(card.person);
  const row: OnSiteRowView = {
    personId,
    name,
    arrivedAt: formatCampTime(since, timeZone, clockFormat),
    place: null,
    isMinor: card.checkOut?.isMinor ?? null,
    pickupOptions: card.checkOut?.pickupOptions ?? [],
  };
  const draft = 'draft' in state ? state.draft : EMPTY_DRAFT;

  return (
    <PersonCardView card={card} timeZone={timeZone} clockFormat={clockFormat}>
      {state.phase === 'done' ? (
        <Notice tone="ok" title={`${name} checked out`} body="Next person in a moment." />
      ) : (
        <CheckOutPanel
          id={`scan-check-out-${personId}`}
          row={row}
          draft={draft}
          busy={state.phase === 'submitting'}
          canOverride={canOverride}
          refusal={state.phase === 'refused' ? state.refusal : null}
          failure={state.phase === 'failed' ? state.message : null}
          onPatch={patch}
          onCancel={onClear}
          onSubmit={() => {
            if ('draft' in state) {
              void submit(state.draft);
            }
          }}
        />
      )}
    </PersonCardView>
  );
}
