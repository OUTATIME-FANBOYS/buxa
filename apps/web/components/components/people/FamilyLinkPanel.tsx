'use client';

import { useState } from 'react';
import { FAMILY_GAP_LABEL, type FamilyGap } from '@buxa/domain';
import { Button } from '@/components/atoms';
import { ShownOnceLink } from '@/components/components/shared';
import { cancelFamilyLinkAction, createFamilyLinkAction, unlinkFamilyLoginAction } from '@/actions/familyLinks';

/**
 * A parent or guardian's family sign-in, on their page: linked, a link waiting, or the button that makes one. A new link is
 * shown once, here; the server keeps only its hash.
 */
export function FamilyLinkPanel({
  personId,
  linked,
  missing,
  pending,
}: {
  personId: string;
  linked: boolean;
  missing: readonly FamilyGap[];
  pending: { id: string; expiresOn: string } | null;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const run = async (action: () => ReturnType<typeof createFamilyLinkAction>) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await action();
      if (result.status === 'error') {
        setMessage(result.message);
      } else {
        setLink(result.status === 'created' ? result.link : null);
      }
    } catch {
      setMessage('Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel" aria-labelledby="family-link-heading">
      <h2 id="family-link-heading" className="people-heading">
        Family sign-in
      </h2>
      {linked ? (
        <>
          <p className="muted">
            {confirming
              ? 'They will stop seeing their children in the family portal at once, and confirmed phones stop working.'
              : 'This person has a family sign-in.'}
          </p>
          <div className="buxa:flex buxa:flex-wrap buxa:gap-2">
            {confirming ? (
              <>
                <Button
                  type="button"
                  variant="glass-danger"
                  disabled={busy}
                  onClick={() => void run(() => unlinkFamilyLoginAction(personId)).then(() => setConfirming(false))}
                >
                  Remove sign-in
                </Button>
                <Button type="button" disabled={busy} onClick={() => setConfirming(false)}>
                  Keep
                </Button>
              </>
            ) : (
              <Button type="button" disabled={busy} onClick={() => setConfirming(true)}>
                Remove sign-in
              </Button>
            )}
          </div>
        </>
      ) : missing.length > 0 ? (
        <p className="muted">{`A link needs ${missing.map(gap => FAMILY_GAP_LABEL[gap]).join(', ')}.`}</p>
      ) : (
        <>
          <p className="muted">
            {pending
              ? `A link is waiting to be used, until ${pending.expiresOn}.`
              : 'A link lets this person sign in and see the children in their household.'}
          </p>
          <div className="buxa:flex buxa:flex-wrap buxa:gap-2">
            <Button
              type="button"
              variant="secondary"
              icon="send"
              disabled={busy}
              onClick={() => void run(() => createFamilyLinkAction(personId))}
            >
              {pending ? 'New link' : 'Create link'}
            </Button>
            {pending && (
              <Button type="button" disabled={busy} onClick={() => void run(() => cancelFamilyLinkAction(pending.id))}>
                Cancel link
              </Button>
            )}
          </div>
          {link && (
            <ShownOnceLink
              label="Family link"
              note="Give this link only to this person. It is shown once, works once, and replaces any earlier link."
              link={link}
            />
          )}
        </>
      )}
      {message && (
        <p className="field-error" role="alert">
          {message}
        </p>
      )}
    </section>
  );
}
