'use client';

import { useEffect, useRef } from 'react';
import type { CheckInMethod } from '@buxa/contracts';
import { Empty } from '@/components/components';
import { Notice } from '@/components/components';
import { PersonCardView } from './PersonCardView';
import { ScanCheckOut } from './ScanCheckOut';
import { OverrideForm } from './OverrideForm';
import { checkInRefusalCopy } from '@buxa/shared';
import { formatCampTime } from '@buxa/shared';
import type { PersonCard } from '@buxa/shared';
import { attendanceDisplayName } from '@buxa/shared';
import type { CheckInState } from '@buxa/shared';
import type { ClockFormat } from '@buxa/domain';
import { Button } from '@/components/atoms';
import { Avatar } from '@/components/elements';

interface Props {
  state: CheckInState;
  timeZone: string;
  clockFormat: ClockFormat;
  canOverride: boolean;
  /** Family members ticked to come in too. */
  ticked?: readonly string[];
  onTick?: (personId: string, on: boolean) => void;
  onCheckIn: (card: PersonCard, method: CheckInMethod, overrideReason?: string) => void;
  onClear: () => void;
}

/** The result for the current state: nothing, a neutral unknown, an error, the person with their one action, a refusal, or the confirmation. */
export function ResultPanel({
  state,
  timeZone,
  clockFormat,
  canOverride,
  ticked = [],
  onTick,
  onCheckIn,
  onClear,
}: Props) {
  const primary = useRef<HTMLButtonElement>(null);
  // Picking a name by mouse or keyboard puts focus on the action; a scan leaves focus where it is.
  const pickedBySearch = state.phase === 'ready' && state.method === 'search';
  useEffect(() => {
    if (pickedBySearch) {
      primary.current?.focus();
    }
  }, [pickedBySearch, state.phase]);

  switch (state.phase) {
    case 'idle':
      return <Empty icon="inbox" title="Ready for the next person" body="Scan a badge, or find a name on the left." />;
    case 'unknown':
      return (
        <Notice tone="neutral" title="Code not recognised" body="Try the scan again, or find the name on the left." />
      );
    case 'error':
      return <Notice tone="crit" title="Could not look that up" body={state.message} />;
    case 'done':
      return (
        <>
          <Notice
            tone="ok"
            title={`${attendanceDisplayName(state.card.person)} checked in`}
            body={`At ${formatCampTime(state.entry.checkedInAt, timeZone, clockFormat)}${state.overridden ? ', with an override on record' : ''}. Next person in a moment.`}
          />
          {state.unassigned && (
            <p role="status" className="buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-2)]">
              Not assigned to a group in this session
            </p>
          )}
        </>
      );
    case 'ready':
    case 'submitting':
    case 'refused':
    case 'failed': {
      const { card } = state;
      // Someone already on site is checked out, not checked in: the same check-out form as the On-site list.
      if (card.onSiteSince !== null) {
        return (
          <ScanCheckOut
            key={card.person.id}
            card={card}
            since={card.onSiteSince}
            timeZone={timeZone}
            clockFormat={clockFormat}
            canOverride={canOverride}
            onClear={onClear}
          />
        );
      }
      const busy = state.phase === 'submitting';
      // The one action is live only when the person can be checked in as they stand (or after a failure, to retry).
      const canSubmit = state.phase === 'ready' || state.phase === 'failed';
      const refusal = state.phase === 'refused' ? state.refusal : null;
      const copy = refusal ? checkInRefusalCopy(refusal, timeZone, clockFormat) : null;
      const offerOverride =
        canOverride && (refusal?.reason === 'not_valid' || refusal?.reason === 'override_needs_reason');

      return (
        <div className="stack">
          <PersonCardView card={card} timeZone={timeZone} clockFormat={clockFormat}>
            {card.family && card.family.campers.length > 0 && (
              <fieldset className="also-arriving">
                <legend>Also arriving?</legend>
                {card.family.campers.map(camper => (
                  <label key={camper.id}>
                    <input
                      type="checkbox"
                      checked={ticked.includes(camper.id)}
                      disabled={!canSubmit}
                      onChange={e => onTick?.(camper.id, e.target.checked)}
                    />
                    <Avatar user={{ name: `${camper.givenName} ${camper.familyName}` }} size={32} />
                    <span>{`${camper.givenName} ${camper.familyName}`}</span>
                    <span className="muted small">Camper · same family</span>
                  </label>
                ))}
              </fieldset>
            )}
            <Button
              variant="primary"
              ref={primary}
              type="button"
              size="lg"
              icon="check"
              disabled={!canSubmit}
              onClick={() => onCheckIn(card, state.method)}
            >
              {busy ? 'Checking in…' : `Check in ${card.person.givenName}`}
            </Button>
            {pickedBySearch && <p className="muted small result-hint">Press Enter to check in</p>}
          </PersonCardView>
          {copy && <Notice tone="crit" title={copy.title} body={copy.body} />}
          {state.phase === 'failed' && <Notice tone="crit" title="Not checked in" body={state.message} />}
          {offerOverride && <OverrideForm busy={busy} onSubmit={reason => onCheckIn(card, state.method, reason)} />}
          {(state.phase === 'refused' || state.phase === 'failed') && (
            <Button variant="ghost" size="lg" type="button" onClick={onClear}>
              Clear and scan the next person
            </Button>
          )}
        </div>
      );
    }
  }
}
