'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Icon } from '@/components/atoms';
import { Pill } from '@/components/elements';
import { ConfirmDialog, Menu } from '@/components/components';
import { createKioskLink, revokeKioskLink } from '@/actions/kiosk';
import { kioskPath } from '@buxa/shared';

export interface KioskLinkLine {
  linkId: string;
  sessionId: string;
  sessionName: string;
  token: string;
}

const STEPS = [
  { title: 'Open the screen on a tablet', body: 'Put it where families arrive.' },
  { title: 'Families scan the QR code', body: 'They use their own phone.' },
  { title: 'Or they use a 4-digit code', body: 'Their phone shows it. They enter it on the tablet.' },
];

/** The change to a working link that waits for a yes: a new one, or none. */
type Pending = { kind: 'replace' | 'revoke'; link: KioskLinkLine };

/** The check-in link tab: one card for each live session, with its tablet link or a way to make one. */
export function KioskLinksPanel({
  sessions,
  links,
}: {
  sessions: { id: string; name: string }[];
  links: KioskLinkLine[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<{ kind: string; message?: string }>) {
    setBusy(true);
    setMessage(null);
    const outcome = await work();
    setBusy(false);
    setPending(null);
    if (outcome.kind === 'ok') {
      router.refresh();
    } else {
      setMessage(outcome.message ?? 'That did not work.');
    }
  }

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${kioskPath(token)}`);
      setMessage('Link copied.');
    } catch {
      setMessage('Could not copy. Open the check-in screen and copy its address.');
    }
  }

  return (
    <div className="checkin-link">
      <section className="checkin-link-list" aria-label="Check-in links">
        {sessions.length === 0 && (
          <p className="muted">No session is live. A check-in link needs a live session that has not ended.</p>
        )}
        {sessions.map(session => {
          const link = links.find(l => l.sessionId === session.id);

          return (
            <article key={session.id} className={`kiosk-card${link ? '' : ' kiosk-card--empty'}`}>
              <span className="kiosk-card-icon" aria-hidden="true">
                <Icon name={link ? 'tablet' : 'link'} size={22} />
              </span>
              <div className="kiosk-card-title">
                <h2>{session.name}</h2>
                <Pill tone={link ? 'ok' : 'neutral'}>{link ? 'Link active' : 'No link'}</Pill>
                <p className="muted">
                  {link ? 'Stops working when the session ends' : 'Families cannot check in on a tablet yet'}
                </p>
              </div>
              {link ? (
                <>
                  <Menu
                    label={`More for ${session.name}`}
                    trigger={<Icon name="more" size={18} />}
                    triggerVariant="glass"
                    className="kiosk-card-menu"
                    items={[
                      { label: 'Replace link…', onSelect: () => setPending({ kind: 'replace', link }) },
                      { label: 'Revoke link…', danger: true, onSelect: () => setPending({ kind: 'revoke', link }) },
                    ]}
                  />
                  <div className="kiosk-card-actions">
                    <Button
                      variant="primary"
                      type="button"
                      icon="tablet"
                      href={kioskPath(link.token)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open check-in screen
                    </Button>
                    <Button variant="glass" type="button" icon="link" onClick={() => void copy(link.token)}>
                      Copy link
                    </Button>
                  </div>
                </>
              ) : (
                <Button
                  variant="glass"
                  type="button"
                  icon="plus"
                  className="kiosk-card-create"
                  disabled={busy}
                  onClick={() => void run(() => createKioskLink(session.id))}
                >
                  Create link
                </Button>
              )}
            </article>
          );
        })}
        {message && (
          <p className="muted" role="status">
            {message}
          </p>
        )}
      </section>

      <aside className="kiosk-help" aria-labelledby="kiosk-help-heading">
        <h2 id="kiosk-help-heading">How it works</h2>
        <ol>
          {STEPS.map((step, i) => (
            <li key={step.title}>
              <span className="kiosk-help-number" aria-hidden="true">
                {i + 1}
              </span>
              <strong>{step.title}</strong>
              <p className="muted">{step.body}</p>
            </li>
          ))}
        </ol>
      </aside>

      {pending && (
        <ConfirmDialog
          title={pending.kind === 'replace' ? 'Replace this link?' : 'Revoke this link?'}
          body={
            <p>
              {pending.kind === 'replace'
                ? `Tablets using the old link for ${pending.link.sessionName} stop working. Open the new one on them.`
                : `Tablets using the link for ${pending.link.sessionName} stop working.`}
            </p>
          }
          variant={pending.kind === 'replace' ? 'neutral' : 'danger'}
          confirmLabel={pending.kind === 'replace' ? 'Replace link' : 'Revoke link'}
          confirmIcon="refresh"
          pending={busy}
          onCancel={() => setPending(null)}
          onConfirm={() =>
            void run(() =>
              pending.kind === 'replace'
                ? createKioskLink(pending.link.sessionId)
                : revokeKioskLink(pending.link.linkId),
            )
          }
        />
      )}
    </div>
  );
}
