'use client';

import { useState } from 'react';
import { checkInAnnouncement, defaultSessionId, type CheckInSessionOption, type PersonCard } from '@buxa/shared';
import { Select } from '@/components/atoms';
import { Notice } from '@/components/components';
import type { CheckInMethod } from '@buxa/contracts';
import { LiveRegion } from '@/components/elements';
import { NameSearch } from './NameSearch';
import { ResultPanel } from './ResultPanel';
import { ScanPanel } from './ScanPanel';
import { useCheckIn } from '@buxa/middleware/hooks/hooks';
import * as attendance from '@/actions/attendance';
import type { ClockFormat } from '@buxa/domain';

interface Props {
  timeZone: string;
  clockFormat: ClockFormat;
  canOverride: boolean;
  /** The camp's sessions in progress or starting today. Empty for a camp without sessions: check-in is then camp-day only. */
  sessions: CheckInSessionOption[];
}

/**
 * The fast screen: a session choice (when the camp has sessions), the scan button and a name search on the left, the result on the
 * right. The session is pre-selected when it is the only one on offer.
 */
export function CheckInConsole({ timeZone, clockFormat, canOverride, sessions }: Props) {
  const { state, scanCode, pickPerson, checkIn, clear } = useCheckIn(attendance);
  const busy = state.phase === 'submitting';
  const [sessionId, setSessionId] = useState<string | null>(() => defaultSessionId(sessions));
  /** The family members ticked to come in with the person shown. */
  const [ticked, setTicked] = useState<string[]>([]);
  /** Ticked family members who could not be checked in. Stays until the next person is chosen. */
  const [missed, setMissed] = useState<string[]>([]);
  const nextPerson = () => {
    setTicked([]);
    setMissed([]);
  };
  const card = 'card' in state ? state.card : null;

  /** The person shown first; the ticked family members only once that one is in. */
  async function checkInFamily(person: PersonCard, method: CheckInMethod, reason?: string) {
    const outcome = await checkIn(person, method, reason, sessionId ?? undefined);
    if (outcome.kind !== 'ok' || !outcome.value.ok) {
      return;
    }
    const failed: string[] = [];
    for (const camper of person.family?.campers.filter(c => ticked.includes(c.id)) ?? []) {
      const also = await attendance.checkIn({
        personId: camper.id,
        method,
        ...(sessionId ? { sessionId } : {}),
      });
      if (also.kind !== 'ok' || !also.value.ok) {
        failed.push(`${camper.givenName} ${camper.familyName}`);
      }
    }
    setTicked([]);
    setMissed(failed);
  }

  return (
    <div className="checkin">
      {sessions.length > 0 && (
        <Select
          label="Session"
          hideLabel
          className="checkin-session"
          options={sessions.map(s => ({ value: s.id, label: s.name }))}
          value={sessionId}
          placeholder="Choose a session"
          onChange={setSessionId}
        />
      )}
      <section className="checkin-input" aria-label="Scan a badge">
        {/* The name search and the scan button share one row, so the row does not move when a result or a list appears. */}
        <div className="checkin-controls">
          <ScanPanel
            disabled={busy}
            onCode={raw => {
              nextPerson();
              void scanCode(raw);
            }}
          />
          <section className="checkin-search" aria-label="Find a person">
            <NameSearch
              selectedId={card?.person.id ?? null}
              onPick={picked => {
                nextPerson();
                pickPerson(picked);
              }}
            />
          </section>
        </div>
      </section>
      {/* On a phone the result follows the scan button, above the name list, so it is visible without scrolling. */}
      <section className="checkin-result" aria-label="Result">
        <ResultPanel
          state={state}
          timeZone={timeZone}
          clockFormat={clockFormat}
          canOverride={canOverride}
          ticked={ticked}
          onTick={(id, on) => setTicked(now => (on ? [...now, id] : now.filter(t => t !== id)))}
          onCheckIn={(person, method, reason) => {
            void checkInFamily(person, method, reason);
          }}
          onClear={() => {
            nextPerson();
            clear();
          }}
        />
        {missed.length > 0 && (
          <Notice tone="crit" title="Not checked in" body={`${missed.join(', ')}. Find them by name to see why.`} />
        )}
      </section>
      <LiveRegion message={checkInAnnouncement(state, timeZone, clockFormat)} />
    </div>
  );
}
