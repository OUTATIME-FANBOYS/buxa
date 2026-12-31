import { Button } from '@/components/atoms';
import { Pill } from '@/components/components';
import type { ChildWaiver } from '@buxa/server/waivers/waivers';
import { signWaiverAction } from './actions';

const MESSAGES: Readonly<Record<string, string>> = {
  signed: 'Signed. Thank you.',
  agree: 'Tick the box to say you have read and agree, then sign.',
  changed: 'The camp published a new version just now. Read it, then sign.',
};

/** The camp's waiver for one child: its state, the text to sign, and the version signed before. */
export function WaiverPanel({
  waiver,
  campId,
  personId,
  childName,
  signedOn,
  result,
}: {
  waiver: ChildWaiver;
  campId: string;
  personId: string;
  childName: string;
  /** The signing time, already in camp time. */
  signedOn: string;
  result?: string;
}) {
  const { current, signed } = waiver;
  const upToDate = current !== null && signed?.version.id === current.id;
  const message = result ? MESSAGES[result] : undefined;

  return (
    <section className="panel stack" aria-labelledby="waivers">
      <h2 id="waivers">Waivers</h2>
      {message ? (
        <p className="parent-note" role="status">
          {message}
        </p>
      ) : null}
      {current === null ? <p className="muted">The camp has not published a waiver.</p> : null}
      {signed ? (
        <>
          <p>
            <Pill tone={upToDate ? 'ok' : 'neutral'}>{upToDate ? 'Signed' : 'Earlier version signed'}</Pill>{' '}
            <span className="muted">{`Version ${signed.version.version}, by ${signed.signerName}, ${signedOn}`}</span>
          </p>
          <details>
            <summary>{`Read what was signed: ${signed.version.title}`}</summary>
            <p className="waiver-text">{signed.version.body}</p>
          </details>
        </>
      ) : null}
      {current !== null && !upToDate ? (
        <form action={signWaiverAction} className="parent-form">
          <p>
            <Pill tone="warn">{signed ? 'A newer version needs your signature' : 'Not signed'}</Pill>
          </p>
          <h3>{`${current.title} (version ${current.version})`}</h3>
          <p className="waiver-text">{current.body}</p>
          <input type="hidden" name="camp" value={campId} />
          <input type="hidden" name="person" value={personId} />
          <input type="hidden" name="version" value={current.id} />
          <label className="waiver-agree">
            <input type="checkbox" name="agree" required />
            {`I have read this and agree, for ${childName}.`}
          </label>
          <Button variant="primary" type="submit">
            Sign
          </Button>
        </form>
      ) : null}
    </section>
  );
}
