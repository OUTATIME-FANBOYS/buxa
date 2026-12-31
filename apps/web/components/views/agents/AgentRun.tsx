'use client';

import { useState } from 'react';
import { Button } from '@/components/atoms';
import { Tag, type TagTone } from '@/components/elements';
import { RUN } from './sample';

type Choice = 'approve' | 'correct' | 'stop';

const LOG: Record<Choice, string> = {
  approve: `You approved “${RUN.asks.text}”. The run continued.`,
  correct: `You corrected the step: ${RUN.asks.correction}. The run continued.`,
  stop: 'You stopped the run. No email was sent.',
};

function Step({ tone, state, text, system }: { tone: TagTone; state: string; text: string; system: string }) {
  return (
    <li>
      <Tag tone={tone}>{state}</Tag>
      <span>{text}</span>
      <span className="muted">{system}</span>
    </li>
  );
}

/** One run, step by step. It waits at the step a person has to decide: pause, approve, correct or stop. */
export function AgentRun() {
  const [choice, setChoice] = useState<Choice | null>(null);
  const [paused, setPaused] = useState(false);
  const stopped = choice === 'stop';

  return (
    <div className="stack">
      <section className="panel stack" aria-labelledby="agent-run">
        <h2 id="agent-run">{RUN.title}</h2>
        <p className="muted">{RUN.request}</p>
        <ol className="agent-steps">
          {RUN.done.map(step => (
            <Step key={step.text} tone="success" state="Done" text={step.text} system={step.system} />
          ))}
          <Step
            tone={choice === null ? 'warning' : stopped ? 'danger' : 'success'}
            state={choice === null ? (paused ? 'Paused' : 'Needs you') : stopped ? 'Stopped' : 'Done'}
            text={choice === 'correct' ? RUN.asks.correction : RUN.asks.text}
            system={RUN.asks.system}
          />
          <Step
            tone={choice && !stopped ? 'success' : 'neutral'}
            state={choice === null ? 'Not started' : stopped ? 'Not run' : 'Done'}
            text={RUN.next.text}
            system={RUN.next.system}
          />
        </ol>
        {choice === null ? (
          <>
            <p role="status">{paused ? 'Paused. Nothing moves until you resume.' : RUN.asks.concern}</p>
            <div className="agent-actions">
              {paused ? (
                <Button variant="primary" onClick={() => setPaused(false)}>
                  Resume
                </Button>
              ) : (
                <>
                  <Button variant="primary" onClick={() => setChoice('correct')}>
                    Move to Wednesdays
                  </Button>
                  <Button variant="secondary" onClick={() => setChoice('approve')}>
                    Enrol anyway
                  </Button>
                  <Button variant="secondary" onClick={() => setPaused(true)}>
                    Pause
                  </Button>
                  <Button variant="ghost" onClick={() => setChoice('stop')}>
                    Stop the run
                  </Button>
                </>
              )}
            </div>
          </>
        ) : (
          <div className="agent-actions">
            <p role="status">{LOG[choice]}</p>
            <Button variant="ghost" onClick={() => setChoice(null)}>
              Start over
            </Button>
          </div>
        )}
      </section>
      <p className="muted">When agents are connected, each decision here is written to the audit log.</p>
    </div>
  );
}
