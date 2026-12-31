'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/atoms';
import { issueKioskCode } from '@/actions/kiosk';

/** On a confirmed phone: shows a 4-digit code to type on the kiosk, with the time it has left. It works once. */
export function KioskCodeButton({ token }: { token: string }) {
  const [code, setCode] = useState<{ code: string; left: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = code !== null && code.left > 0;

  useEffect(() => {
    if (!running) {
      return;
    }
    const timer = setInterval(() => setCode(c => (c === null ? null : { ...c, left: c.left - 1 })), 1000);

    return () => clearInterval(timer);
  }, [running]);

  async function show() {
    setBusy(true);
    setMessage(null);
    const reply = await issueKioskCode(token);
    setBusy(false);
    if (reply.kind === 'ok') {
      setCode({ code: reply.value.code, left: reply.value.seconds });
    } else {
      setCode(null);
      setMessage(reply.message);
    }
  }

  return (
    <section className="kiosk-phone" aria-label="Code for the kiosk">
      {code !== null && code.left > 0 ? (
        <>
          <p className="muted">Type this code on the kiosk. It works once.</p>
          <p className="kiosk-phone-code">{code.code}</p>
          <p className="muted">{`${Math.floor(code.left / 60)}:${String(code.left % 60).padStart(2, '0')} left`}</p>
        </>
      ) : code !== null ? (
        <p className="muted" role="status">
          The code has expired.
        </p>
      ) : null}
      <Button
        variant="glass"
        size="lg"
        fullWidth
        type="button"
        disabled={busy}
        onClick={() => {
          void show();
        }}
      >
        {code === null ? 'Show a code for the kiosk' : 'Show a new code'}
      </Button>
      {message ? (
        <p className="muted" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
}
