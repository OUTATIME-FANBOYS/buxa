'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Select } from '@/components/atoms';
import { createKioskLink, revokeKioskLink } from '@/actions/kiosk';
import { kioskPath } from '@buxa/shared';

export interface KioskLinkLine {
  linkId: string;
  sessionId: string;
  sessionName: string;
  token: string;
}

/** The check-in link tab: make a tablet link for a session, and copy, open, replace or revoke the ones that work. */
export function KioskLinksPanel({
  sessions,
  links,
}: {
  sessions: { id: string; name: string }[];
  links: KioskLinkLine[];
}) {
  const router = useRouter();
  const [chosen, setChosen] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sessionId = chosen ?? (sessions.length === 1 ? sessions[0].id : null);
  const hasLink = links.some(link => link.sessionId === sessionId);

  async function run(work: () => Promise<{ kind: string; message?: string }>) {
    setBusy(true);
    setMessage(null);
    const outcome = await work();
    setBusy(false);
    if (outcome.kind === 'ok') {
      router.refresh();
    } else {
      setMessage(outcome.message ?? 'That did not work.');
    }
  }

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${kioskPath(token)}`);
      setMessage('Copied.');
    } catch {
      setMessage('Could not copy. Open the link on the tablet and copy its address.');
    }
  }

  return (
    <section className="buxa:grid buxa:gap-4" aria-label="Check-in links">
      <p className="muted">
        Open a session’s link on a tablet. Families scan its QR code, or type the 4-digit code their phone shows. A link
        stops working when its session ends.
      </p>
      {sessions.length === 0 ? (
        <p className="muted">No session is live. A check-in link needs a live session that has not ended.</p>
      ) : (
        <div className="kiosk-create">
          <Select
            label="Session"
            placeholder="Choose a session"
            options={sessions.map(s => ({ value: s.id, label: s.name }))}
            value={sessionId}
            onChange={setChosen}
          />
          <Button
            variant="primary"
            type="button"
            disabled={busy || sessionId === null}
            onClick={() => {
              if (sessionId !== null) {
                void run(() => createKioskLink(sessionId));
              }
            }}
          >
            {hasLink ? 'Replace link' : 'Create link'}
          </Button>
        </div>
      )}
      {links.length > 0 ? (
        <ul className="buxa:grid buxa:gap-3 buxa:list-none buxa:p-0">
          {links.map(link => (
            <li key={link.linkId} className="kiosk-link">
              <span>{link.sessionName}</span>
              <span className="kiosk-link-actions">
                <Button
                  variant="glass"
                  type="button"
                  href={kioskPath(link.token)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open
                </Button>
                <Button
                  variant="glass"
                  type="button"
                  icon="copy"
                  onClick={() => {
                    void copy(link.token);
                  }}
                >
                  Copy link
                </Button>
                <Button
                  variant="glass"
                  type="button"
                  icon="refresh"
                  disabled={busy}
                  onClick={() => {
                    void run(() => createKioskLink(link.sessionId));
                  }}
                >
                  Replace
                </Button>
                <Button
                  variant="glass-danger"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void run(() => revokeKioskLink(link.linkId));
                  }}
                >
                  Revoke
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {message ? (
        <p className="muted" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
}
