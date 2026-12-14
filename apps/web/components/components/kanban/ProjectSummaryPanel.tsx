'use client';

import { useState, useTransition } from 'react';
import { useStore } from '@buxa/middleware/providers/providers';
import { generateProjectSummaryAction } from '@/actions/kanban';
import { Button } from '@/components/atoms';
import type { StoredProjectSummary } from '@buxa/server/projectSummary/ProjectSummaryRepository';

/** When the summary was written, as the screen shows it. The time is read in the browser's own zone. */
function generatedLabel(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * The project's summary: the latest stored summary, what moved, what is blocked and what is due, written by the summary agent. Any
 * person who can see the project reads it. "Generate new summary" writes a fresh one (a real button, with a pending state). The
 * agent never changes a task, so this panel has no edit controls.
 */
export function ProjectSummaryPanel({
  projectId,
  initial,
}: {
  projectId: string;
  initial: readonly StoredProjectSummary[];
}) {
  const { readOnly } = useStore();
  const [latest, setLatest] = useState<StoredProjectSummary | null>(initial[0] ?? null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const generate = () => {
    setError(null);
    startTransition(async () => {
      const outcome = await generateProjectSummaryAction(projectId);
      if (outcome.kind === 'ok') {
        setLatest(outcome.value);
      } else {
        setError(outcome.message);
      }
    });
  };

  const body = latest?.body;

  return (
    <section className="panel" aria-labelledby="project-summary-title" aria-busy={pending}>
      <div className="panel-head">
        <h2 id="project-summary-title">Summary</h2>
        <Button variant="secondary" size="sm" onClick={generate} disabled={pending || readOnly}>
          {pending ? 'Generating summary…' : 'Generate new summary'}
        </Button>
      </div>

      {body && latest ? (
        <>
          <p className="muted small">
            Written by the {body.producedBy.name} on{' '}
            <time dateTime={latest.generatedAt} suppressHydrationWarning>
              {generatedLabel(latest.generatedAt)}
            </time>
            . It covers {body.periods.moved} for what moved and {body.periods.due} for what is due.
          </p>
          {body.sections.map(section => (
            <div key={section.key} className="stack">
              <h3>{section.heading}</h3>
              <p>{section.line}</p>
              {section.items.length > 0 && (
                <ul>
                  {section.items.map((item, index) => (
                    <li key={`${section.key}-${index}`}>
                      <strong>{item.title}</strong> <span className="muted small">{item.note}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </>
      ) : (
        <p className="muted">No summary yet. Generate one to see what moved, what is blocked and what is due.</p>
      )}

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
