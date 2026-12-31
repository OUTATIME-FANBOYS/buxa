'use client';

import { useState, useTransition } from 'react';
import { useStore } from '@buxa/middleware/providers/providers';
import { generateProjectSummaryAction } from '@/actions/kanban';
import { Button, Icon } from '@/components/atoms';
import { Pill } from '@/components/elements';
import { Dialog } from '@/components/components/shared';
import type { ProjectSummaryBody, SummarySection } from '@buxa/domain';
import type { ProjectSummaryView } from '@buxa/server/composers/projectSummary/summaryView';

/** One section of the drawer: its label, the one-line answer, and each item as a card with a status pill. */
function SummarySectionView({ section }: { section: SummarySection }) {
  const isEmptyMarker = section.items.length === 0;

  return (
    <section className="summary-section" aria-label={section.heading}>
      <h3 className="summary-section-heading">{section.heading}</h3>
      {isEmptyMarker ? (
        <p className="summary-empty-row">
          <Pill tone={section.key === 'blocked' ? 'ok' : 'neutral'} size="sm">
            {section.key === 'blocked' ? 'Nothing blocked' : 'Nothing due'}
          </Pill>
          <span>{section.line}</span>
        </p>
      ) : (
        <ul className="summary-items">
          {section.items.map((item, index) => (
            <li key={`${section.key}-${index}`} className="summary-item-card">
              <span className="summary-item-title">{item.title}</span>
              <Pill tone="brand" size="sm">
                {item.note}
              </Pill>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The project header's summary button: a sparkle icon beside Share. It opens the project's summary in a drawer: the title and the
 * period it covers, then what moved, what is blocked and what is due, then a pinned button that writes a new summary. The agent
 * never changes a task, so the drawer has no edit controls.
 */
export function ProjectSummaryButton({
  projectId,
  initial,
}: {
  projectId: string;
  initial: readonly ProjectSummaryView[];
}) {
  const { readOnly } = useStore();
  const [latest, setLatest] = useState<ProjectSummaryView | null>(initial[0] ?? null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);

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

  const body: ProjectSummaryBody | undefined = latest?.body;

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="button-reveal"
        icon="sparkles"
        aria-label="Project summary"
        title="Project summary"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          if (!readOnly) {
            generate();
          }
        }}
      >
        <span className="button-reveal__label">Summary</span>
      </Button>
      {open && (
        <Dialog
          drawer
          title="Project summary"
          onClose={() => setOpen(false)}
          className="summary-drawer"
          footer={
            <Button variant="primary" onClick={generate} disabled={pending || readOnly}>
              {pending ? 'Generating summary…' : 'Generate new summary'}
            </Button>
          }
        >
          {close => (
            <>
              <header className="summary-drawer-head">
                <div>
                  <h2 className="summary-drawer-title">
                    <Icon name="sparkles" size={18} className="summary-drawer-icon" />
                    Project summary
                  </h2>
                  {body && latest && (
                    <p className="summary-drawer-sub muted small">
                      <time dateTime={latest.generatedAt} suppressHydrationWarning>
                        {latest.generatedLabel}
                      </time>{' '}
                      · covers {body.periods.moved}
                    </p>
                  )}
                </div>
                <Button iconOnly variant="ghost" size="sm" icon="x" aria-label="Close" onClick={close} />
              </header>

              <div className="summary-drawer-body" aria-busy={pending}>
                {body ? (
                  body.sections.map(section => <SummarySectionView key={section.key} section={section} />)
                ) : (
                  <p className="muted">No summary yet. Use Generate new summary to write one.</p>
                )}
                {body?.facts && body.facts.length > 0 && (
                  <section className="summary-evidence" aria-label="Evidence">
                    <h3 className="summary-section-heading">Evidence</h3>
                    {body.facts.map(fact => (
                      <details key={fact.key} className="summary-evidence-item">
                        <summary>
                          <span className="summary-evidence-label">{fact.label}</span>
                          <strong>{fact.value}</strong>
                        </summary>
                        {fact.tasks.length > 0 ? (
                          <ul className="summary-evidence-tasks">
                            {fact.tasks.map((task, index) => (
                              <li key={`${fact.key}-${index}`}>
                                <span>{task.title}</span> <span className="muted small">{task.detail}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="muted small">No tasks sit behind this number.</p>
                        )}
                        {fact.total > fact.tasks.length && (
                          <p className="muted small">
                            Showing {fact.tasks.length} of {fact.total}.
                          </p>
                        )}
                      </details>
                    ))}
                  </section>
                )}
                {body && (
                  <p className="summary-drawer-note muted small">
                    Written by the {body.producedBy.name}. It only reads tasks you can see.
                  </p>
                )}
                {error && (
                  <p className="field-error" role="alert">
                    {error}
                  </p>
                )}
              </div>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}
