'use client';

import { useState, type FormEvent } from 'react';
import type { AssistantOutcome } from '@buxa/server/assistant';
import { Button, TextField } from '@/components/atoms';
import { Tag } from '@/components/elements';
import { Dialog } from '@/components/components/shared';
import { askAssistantAction, assistantCapabilitiesAction } from '@/actions/assistant';
import { PlanCard } from './PlanCard';

type Capabilities = NonNullable<Awaited<ReturnType<typeof assistantCapabilitiesAction>>>;
type Message = { from: 'you'; text: string } | { from: 'assistant'; outcome: AssistantOutcome };

const ADMIN_PROMPTS = [
  'Create a session with classes',
  'Which classes have no instructor?',
  'Summarise the classes this week',
];
const OTHER_PROMPTS = ['What classes are on this week?', 'List the sessions'];

const READ_LABEL: Record<string, string> = {
  'sessions.list': 'your sessions',
  'classes.list': 'your classes',
  'instructors.list': 'your instructors',
  'rooms.list': 'your rooms',
  'tasks.list': 'your tasks',
  'tasks.get': 'a task',
};

/** The "Ask Buxa" button in the top bar and the panel it opens. The conversation lasts until the panel is reset or the page reloads. */
export function AskBuxa() {
  const [open, setOpen] = useState(false);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  function show() {
    setOpen(true);
    void assistantCapabilitiesAction().then(setCapabilities);
  }

  async function send(request: string) {
    const trimmed = request.trim();
    if (!trimmed || busy) {
      return;
    }
    setText('');
    setBusy(true);
    setMessages(now => [...now, { from: 'you', text: trimmed }]);
    const outcome = await askAssistantAction(trimmed);
    setMessages(now => [...now, { from: 'assistant', outcome }]);
    setBusy(false);
  }

  const ready = capabilities?.enabled === true && capabilities.connected;

  return (
    <>
      <Button type="button" variant="glass" size="sm" onClick={show} aria-haspopup="dialog" aria-expanded={open}>
        Ask Buxa
      </Button>
      {open && (
        <Dialog drawer title="Ask Buxa" onClose={() => setOpen(false)} className="assistant-panel">
          {close => (
            <>
              <header className="assistant-head">
                <h2>Ask Buxa</h2>
                {capabilities && (
                  <Tag tone={capabilities.canCreate ? 'accent' : 'neutral'}>
                    {capabilities.canCreate ? 'Can create sessions and classes' : 'Read only'}
                  </Tag>
                )}
                <Button type="button" size="sm" variant="ghost" onClick={() => setMessages([])}>
                  New chat
                </Button>
                <Button type="button" size="sm" iconOnly icon="x" aria-label="Close" onClick={close} />
              </header>
              {capabilities && !capabilities.enabled && (
                <p role="status" className="assistant-state">
                  The assistant is turned off for your camp or your role.
                </p>
              )}
              {capabilities?.enabled && !capabilities.connected && (
                <p role="status" className="assistant-state">
                  No model provider connected. The rest of Buxa works as usual.
                </p>
              )}
              <div className="assistant-messages" aria-live="polite">
                {messages.length === 0 && ready && (
                  <div className="assistant-starters">
                    {(capabilities.canCreate ? ADMIN_PROMPTS : OTHER_PROMPTS).map(prompt => (
                      <Button type="button" size="sm" key={prompt} onClick={() => void send(prompt)}>
                        {prompt}
                      </Button>
                    ))}
                  </div>
                )}
                {messages.map((message, i) =>
                  message.from === 'you' ? (
                    <p className="assistant-you" key={i}>
                      {message.text}
                    </p>
                  ) : (
                    <Reply key={i} outcome={message.outcome} />
                  ),
                )}
                {busy && <p className="muted">Thinking…</p>}
              </div>
              <form
                className="assistant-input"
                onSubmit={(event: FormEvent) => {
                  event.preventDefault();
                  void send(text);
                }}
              >
                <TextField
                  label="Message"
                  hideLabel
                  placeholder="Ask about sessions and classes"
                  value={text}
                  onChange={setText}
                  isDisabled={!ready}
                />
                <Button variant="primary" disabled={!ready || busy}>
                  Send
                </Button>
                <p className="muted">
                  Acts with your permissions{capabilities ? ` as ${capabilities.role}` : ''}. Changes need your
                  confirmation.
                </p>
              </form>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}

function Reply({ outcome }: { outcome: AssistantOutcome }) {
  if (outcome.kind === 'plan') {
    return <PlanCard plan={outcome.plan} />;
  }
  if (outcome.kind === 'answer') {
    return (
      <div className="assistant-reply">
        {outcome.results.map((result, i) => (
          <p className="muted" key={i}>
            ✓ Read {READ_LABEL[result.tool] ?? result.tool}
          </p>
        ))}
        <p>{outcome.text}</p>
        {outcome.results.map((result, i) => (
          <ul key={i}>
            {(result.data as Array<{ id?: string; name?: string; title?: string }>).map((row, j) => (
              <li key={row.id ?? j}>{row.name ?? row.title}</li>
            ))}
          </ul>
        ))}
      </div>
    );
  }

  // Older one-change drafts are not offered in the app, so there is no card for them.
  return <p className="assistant-reply">{outcome.kind === 'draft' ? 'That is not available yet.' : outcome.message}</p>;
}
