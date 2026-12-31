'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Icon } from '@/components/atoms';
import { BrandMark } from '@/components/elements';
import { checkInAtKiosk, closeKiosk, redeemKioskCode } from '@/actions/kiosk';
import type { KioskChildLine } from '@buxa/shared';
import { GateChildLines } from './GateChildLines';

const DIGITS = 4;
/** An untouched screen clears after this long, so one family's children are not left up for the next. */
const IDLE_MS = 30_000;
/** How long the result of a check-in stays before the keypad comes back. */
const RESULT_SECONDS = 5;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/**
 * The tablet's screen: the QR code beside a keypad, then the children of the family the code belongs to, then who was checked in.
 * The grant for that family lives only in this component's state, and is ended on Done, after a check-in, and after an idle time.
 * Check-in only.
 */
export function KioskScreen({
  token,
  campName,
  sessionName,
  qr,
}: {
  token: string;
  campName: string;
  sessionName: string;
  /** The QR code's side length and path, drawn by the server. */
  qr: { size: number; d: string };
}) {
  const [code, setCode] = useState('');
  const [family, setFamily] = useState<{ grant: string; children: KioskChildLine[] } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Set once a check-in run ends with at least one child in: the success screen. */
  const [arrived, setArrived] = useState<string[] | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(RESULT_SECONDS);
  const [touches, setTouches] = useState(0);
  const checkedIn = useRef<string[]>([]);

  const clear = useCallback(() => {
    if (family) {
      void closeKiosk(token, family.grant);
    }
    checkedIn.current = [];
    setFamily(null);
    setArrived(null);
    setCode('');
    setMessage(null);
  }, [family, token]);

  const dirty = family !== null || code !== '' || message !== null;
  useEffect(() => {
    if (!dirty || busy || arrived) {
      return;
    }
    const timer = setTimeout(clear, IDLE_MS);

    return () => clearTimeout(timer);
  }, [dirty, busy, arrived, touches, clear]);

  useEffect(() => {
    if (!arrived) {
      return;
    }
    if (secondsLeft === 0) {
      clear();

      return;
    }
    const timer = setTimeout(() => setSecondsLeft(left => left - 1), 1000);

    return () => clearTimeout(timer);
  }, [arrived, secondsLeft, clear]);

  async function press(digit: string) {
    if (code.length >= DIGITS) {
      return;
    }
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
  const header = (
    <header className="kiosk-header">
      <BrandMark size={52} />
      <div>
        <h1>{`Welcome to ${campName}`}</h1>
        <p className="muted">{sessionName}</p>
      </div>
      <Clock />
    </header>
  );

  if (arrived) {
    return (
      <main className="kiosk">
        {header}
        <section className="kiosk-done" role="status">
          <span className="kiosk-done-mark" aria-hidden="true">
            <Icon name="check" size={56} />
          </span>
          <h2>You&rsquo;re checked in</h2>
          <p className="muted">Have a great day.</p>
          <ul>
            {arrived.map((name, i) => (
              <li key={`${name}-${i}`}>
                <span className="kiosk-done-initial" aria-hidden="true">
                  {name.charAt(0)}
                </span>
                {name}
              </li>
            ))}
          </ul>
          {arrived.length < (family?.children.filter(c => !c.onSite).length ?? 0) && (
            <p className="muted">Anyone else arriving? Enter your code again, or ask a staff member.</p>
          )}
          <Button variant="primary" size="lg" type="button" onClick={clear}>
            Done
          </Button>
          <p className="muted small">{`This screen clears in ${secondsLeft} second${secondsLeft === 1 ? '' : 's'}`}</p>
        </section>
      </main>
    );
  }

  return (
    <main className="kiosk">
      {header}
      <section className="panel kiosk-side" aria-labelledby="kiosk-scan-heading">
        <StepHeading
          step={1}
          id="kiosk-scan-heading"
          title="Scan with your phone"
          body="Open your camera and point it here"
        />
        <svg
          className="kiosk-qr"
          viewBox={`0 0 ${qr.size} ${qr.size}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label="QR code to check in on your phone"
        >
          <rect width={qr.size} height={qr.size} fill="#fff" />
          <path d={qr.d} fill="#000" />
        </svg>
        <p className="muted">Check in on your phone, or get a 4-digit code</p>
      </section>
      <section className="panel kiosk-side" aria-labelledby="kiosk-code-heading">
        {family ? (
          <div className="kiosk-family" onPointerDown={touched} onKeyDown={touched}>
            <h2 id="kiosk-code-heading" className="kiosk-heading">
              Who is here?
            </h2>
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
                const result = outcome.kind === 'ok' ? outcome.value : 'refused';
                if (result === 'ok') {
                  checkedIn.current.push(child.givenName);
                }

                return result;
              }}
              onDone={() => {
                setBusy(false);
                // With nobody in, the list stays up and says why for each child.
                if (checkedIn.current.length > 0) {
                  setSecondsLeft(RESULT_SECONDS);
                  setArrived([...checkedIn.current]);
                }
              }}
            />
            <Button variant="glass" size="lg" fullWidth type="button" onClick={clear}>
              Done
            </Button>
          </div>
        ) : (
          <>
            <StepHeading
              step={2}
              id="kiosk-code-heading"
              title="Got a code? Type it here"
              body="It shows on your phone"
            />
            <div className="kiosk-pad">
              <p className="kiosk-digits" aria-label={`${code.length} of ${DIGITS} digits entered`} role="status">
                {Array.from({ length: DIGITS }, (_, i) => (
                  <span
                    key={i}
                    className={`kiosk-digit${i === code.length ? ' kiosk-digit--next' : ''}`}
                    aria-hidden="true"
                  >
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
                  icon="backspace"
                  aria-label="Delete the last digit"
                  disabled={busy}
                  onClick={() => setCode(previous => previous.slice(0, -1))}
                >
                  Delete
                </Button>
              </div>
            </div>
          </>
        )}
      </section>
      <p className="kiosk-footer muted">Need help? Ask a staff member.</p>
    </main>
  );
}

function StepHeading({ step, id, title, body }: { step: number; id: string; title: string; body: string }) {
  return (
    <div className="kiosk-step">
      <span className="kiosk-step-number" aria-hidden="true">
        {step}
      </span>
      <div>
        <h2 id={id}>{title}</h2>
        <p className="muted">{body}</p>
      </div>
    </div>
  );
}

/** The tablet's own time. Empty until the page is running, so the server's clock is never shown. */
function Clock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 10_000);

    return () => clearInterval(timer);
  }, []);

  return <time className="kiosk-clock">{now?.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>;
}
