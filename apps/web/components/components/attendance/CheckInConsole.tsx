'use client';

import { useState } from 'react';
import { checkInAnnouncement, defaultSessionId, type CheckInSessionOption } from '@buxa/shared';
import { Select } from '@/components/atoms';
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

  return (
    <div className="checkin">
      <section className="checkin-input" aria-label="Scan a badge">
        {sessions.length > 0 && (
          <Select
            label="Session"
            options={sessions.map(s => ({ value: s.id, label: s.name }))}
            value={sessionId}
            placeholder="Choose a session"
            onChange={setSessionId}
          />
        )}
        {/* The scan button and the name search share one row, so the row does not move when a result or a list appears. */}
        <div className="checkin-controls">
          <ScanPanel
            disabled={busy}
            onCode={raw => {
              void scanCode(raw);
            }}
          />
          <section className="checkin-search" aria-label="Find a person">
            <NameSearch onPick={pickPerson} />
          </section>
        </div>
      </section>
      {/* On a phone the result follows the scan button, above the name search, so it is visible without scrolling. */}
      <section className="checkin-result" aria-label="Result">
        <ResultPanel
          state={state}
          timeZone={timeZone}
          clockFormat={clockFormat}
          canOverride={canOverride}
          onCheckIn={(card, method, reason) => {
            void checkIn(card, method, reason, sessionId ?? undefined);
          }}
          onClear={clear}
        />
      </section>
      <LiveRegion message={checkInAnnouncement(state, timeZone, clockFormat)} />
    </div>
  );
}
