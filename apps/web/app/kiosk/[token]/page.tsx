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

  return (
    <KioskScreen
      token={token}
      campName={status.campName}
      sessionName={status.sessionName}
      qr={qrPath(`${await requestOrigin()}${gatePath(status.phoneToken)}`)}
    />
  );
}
