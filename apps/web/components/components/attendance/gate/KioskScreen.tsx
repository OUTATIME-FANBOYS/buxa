'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/atoms';
import { checkInAtKiosk, closeKiosk, redeemKioskCode } from '@/actions/kiosk';
import type { KioskChildLine } from '@buxa/shared';
import { GateChildLines } from './GateChildLines';

const DIGITS = 4;
/** An untouched screen clears after this long, so one family's children are not left up for the next. */
const IDLE_MS = 30_000;
/** How long the result of a check-in stays before the keypad comes back. */
const RESULT_MS = 6_000;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/**
 * The tablet's code side: a keypad, then the children of the family the code belongs to. The grant for that family lives only in
 * this component's state, and is ended on Done, after a check-in, and after an idle time. Check-in only.
 */
export function KioskScreen({ token, sessionName }: { token: string; sessionName: string }) {
  const [code, setCode] = useState('');
  const [family, setFamily] = useState<{ grant: string; children: KioskChildLine[] } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const [touches, setTouches] = useState(0);

  const clear = useCallback(() => {
    if (family) {
      void closeKiosk(token, family.grant);
    }
    setFamily(null);
    setFinished(false);
    setCode('');
    setMessage(null);
  }, [family, token]);

  const dirty = family !== null || code !== '' || message !== null;
  useEffect(() => {
    if (!dirty || busy) {
      return;
    }
    const timer = setTimeout(clear, finished ? RESULT_MS : IDLE_MS);

    return () => clearTimeout(timer);
  }, [dirty, busy, finished, touches, clear]);

  async function press(digit: string) {
    const next = `${code}${digit}`;
    setMessage(null);
    setCode(next);
    if (next.length < DIGITS) {
      return;
    }
    setBusy(true);
    const reply = await redeemKioskCode(token, next);
    setBusy(false);
    setCode('');
    if (reply.kind === 'ok') {
      setFamily(reply.value);
    } else {
      setMessage(reply.message);
    }
  }

  const touched = () => setTouches(count => count + 1);

  if (family) {
    return (
      <div className="kiosk-family" onPointerDown={touched} onKeyDown={touched}>
        <h2 className="kiosk-heading">Who is here?</h2>
        <GateChildLines
          lines={family.children.map(child => ({
            personId: child.personId,
            givenName: child.givenName,
            familyName: `${child.familyInitial}.`,
            sessionId: token,
            sessionName,
            onSite: child.onSite,
          }))}
          checkIn={async child => {
            setBusy(true);
            const outcome = await checkInAtKiosk(token, family.grant, child.personId);

            return outcome.kind === 'ok' ? outcome.value : 'refused';
          }}
          onDone={() => {
            setBusy(false);
            setFinished(true);
          }}
        />
        <Button variant="glass" size="lg" fullWidth type="button" onClick={clear}>
          Done
        </Button>
      </div>
    );
  }

  return (
    <div className="kiosk-pad">
      <h2 className="kiosk-heading">Enter your code</h2>
      <p className="kiosk-digits" aria-label={`${code.length} of ${DIGITS} digits entered`} role="status">
        {Array.from({ length: DIGITS }, (_, i) => (
          <span key={i} className="kiosk-digit" aria-hidden="true">
            {code[i] ?? ''}
          </span>
        ))}
      </p>
      <p className="kiosk-message" role="alert">
        {busy ? 'Checking…' : message}
      </p>
      <div className="kiosk-keys">
        {KEYS.map(key => (
          <Button
            key={key}
            variant="glass"
            type="button"
            className="kiosk-key"
            disabled={busy}
            onClick={() => {
              void press(key);
            }}
          >
            {key}
          </Button>
        ))}
        <Button variant="ghost" type="button" className="kiosk-key" disabled={busy} onClick={clear}>
          Clear
        </Button>
        <Button
          variant="glass"
          type="button"
          className="kiosk-key"
          disabled={busy}
          onClick={() => {
            void press('0');
          }}
        >
          0
        </Button>
        <Button
          variant="ghost"
          type="button"
          className="kiosk-key"
          aria-label="Delete the last digit"
          disabled={busy}
          onClick={() => setCode(previous => previous.slice(0, -1))}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}
