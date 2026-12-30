import type { Metadata } from 'next';
import { KioskScreen } from '@/components/components/attendance/gate';
import { loadKioskStatus, requestOrigin } from '@buxa/server/composers/index.server';
import { gatePath, qrPath } from '@buxa/shared';

export const metadata: Metadata = { title: 'Check-in kiosk', robots: { index: false, follow: false } };

/**
 * A session's tablet kiosk, without sign-in. One side is a QR code for the family's phone, the other a keypad for the 4-digit code a
 * confirmed phone shows. The QR code carries a different token from this page's address, so a phone that scans it has no keypad.
 */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const status = await loadKioskStatus(token);

  if (status.kind === 'invalid') {
    return (
      <main className="auth">
        <div className="auth-card">
          <h1>This check-in link is not valid</h1>
          <p className="muted">Ask a staff member.</p>
        </div>
      </main>
    );
  }

  const { size, d } = qrPath(`${await requestOrigin()}${gatePath(status.phoneToken)}`);

  return (
    <main className="kiosk">
      <header className="kiosk-header">
        <h1>{`Check in at ${status.campName}`}</h1>
        <p className="muted">{status.sessionName}</p>
      </header>
      <section className="panel kiosk-side" aria-labelledby="kiosk-scan-heading">
        <h2 id="kiosk-scan-heading" className="kiosk-heading">
          Scan with your phone
        </h2>
        <svg
          className="kiosk-qr"
          viewBox={`0 0 ${size} ${size}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label="QR code to check in on your phone"
        >
          <rect width={size} height={size} fill="#fff" />
          <path d={d} fill="#000" />
        </svg>
        <p className="muted">Check in on your phone, or get a code to type here.</p>
      </section>
      <section className="panel kiosk-side" aria-label="Check in with a code">
        <KioskScreen token={token} sessionName={status.sessionName} />
      </section>
    </main>
  );
}
