import { notFound } from 'next/navigation';
import { Button, TextField } from '@/components/atoms';
import { Empty, PageHeader } from '@/components/components';
import { publishWaiverAction } from '@/actions/waivers';
import { loadWaivers } from '@buxa/server/composers/index.server';

/** Dates only: a signature's day is what staff compare; the family sees the time. */
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Publish the waiver and see who signed. A published version is never edited: a change is a new version. */
export async function WaiversScreen({ published, error }: { published?: string; error?: string }) {
  const overview = await loadWaivers();
  if (!overview) {
    notFound();
  }
  const [current] = overview.versions;
  const { unsigned } = overview;

  return (
    <div className="page stack">
      <PageHeader title="Waivers" subtitle="Families sign the newest version in their portal." />
      {published === '1' ? <p role="status">Published.</p> : null}
      {error === 'draft' ? <p role="alert">Enter a title and the waiver text (up to 20,000 characters).</p> : null}

      {current ? (
        <section className="panel stack" aria-labelledby="waiver-unsigned">
          <h2 id="waiver-unsigned">{`${unsigned.count} camper${unsigned.count === 1 ? '' : 's'} still to sign version ${current.version}`}</h2>
          {unsigned.names.length > 0 ? (
            <details>
              <summary>Show names</summary>
              <p>{unsigned.names.join(', ')}</p>
              {unsigned.count > unsigned.names.length ? (
                <p className="muted">{`and ${unsigned.count - unsigned.names.length} more`}</p>
              ) : null}
            </details>
          ) : null}
        </section>
      ) : (
        <Empty icon="file" title="No waiver yet" body="Publish one below. Families can then sign it." />
      )}

      <section className="panel" aria-labelledby="waiver-publish">
        <h2 id="waiver-publish">{current ? 'Publish a new version' : 'Publish the waiver'}</h2>
        <p className="muted">
          {current
            ? 'Every camper will need signing again. Earlier signatures keep their version.'
            : 'A published version cannot be edited. To change it, publish a new one.'}
        </p>
        <form action={publishWaiverAction} className="parent-form">
          <TextField label="Title" name="title" defaultValue={current?.title ?? ''} maxLength={200} isRequired />
          <label className="stack">
            <span>Waiver text</span>
            <textarea name="body" rows={12} maxLength={20000} required defaultValue={current?.body ?? ''} />
          </label>
          <Button variant="primary" type="submit">
            {current ? `Publish version ${current.version + 1}` : 'Publish'}
          </Button>
        </form>
      </section>

      {overview.versions.map(version => (
        <section key={version.id} className="panel stack" aria-label={`Version ${version.version}`}>
          <h2>{`Version ${version.version}: ${version.title}`}</h2>
          <p className="muted">{`Published ${day(version.createdAt)} · ${version.signatureCount} signed`}</p>
          <details>
            <summary>Read the text</summary>
            <p className="waiver-text">{version.body}</p>
          </details>
          {version.signatures.length > 0 ? (
            <details>
              <summary>Who signed</summary>
              <ul className="parent-rows">
                {version.signatures.map((s, i) => (
                  <li key={`${s.camperName}-${i}`}>
                    <span>{s.camperName}</span>
                    <span className="muted">{`${s.signerName}, ${day(s.signedAt)}`}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ))}
    </div>
  );
}
