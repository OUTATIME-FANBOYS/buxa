'use client';

import { useState, type FormEvent } from 'react';
import type { AssistantOutcome, ChatEntry } from '@buxa/server/assistant';
import { Button, TextField } from '@/components/atoms';
import { Tag } from '@/components/elements';
import { Dialog } from '@/components/components/shared';
import {
  askAssistantAction,
  assistantCapabilitiesAction,
  deleteChatAction,
  listChatsAction,
  openChatAction,
} from '@/actions/assistant';
import { AnswerText } from './AnswerText';
import { CreatedCard, PlanCard } from './PlanCard';

type Capabilities = NonNullable<Awaited<ReturnType<typeof assistantCapabilitiesAction>>>;
type Message =
  | { from: 'you'; text: string }
  | { from: 'assistant'; outcome: AssistantOutcome }
  // A saved message, from a chat that was opened again.
  | { from: 'saved'; entry: Extract<ChatEntry, { from: 'assistant' }> };
type Chats = Awaited<ReturnType<typeof listChatsAction>>;

const fromEntry = (entry: ChatEntry): Message =>
  entry.from === 'you' ? { from: 'you', text: entry.text } : { from: 'saved', entry };

const ADMIN_PROMPTS = [
  'Create a session with classes',
  'Which classes have no instructor?',
  'Summarise the classes this week',
];
const OTHER_PROMPTS = ['What classes are on this week?', 'List the sessions'];

const READ_LABEL: Record<string, string> = {
  'sessions.list': 'sessions',
  'classes.list': 'classes',
  'instructors.list': 'instructors',
  'rooms.list': 'rooms',
  'tasks.list': 'tasks',
  'tasks.get': 'a task',
};

/** The "Ask Buxa" button in the top bar and the panel it opens. Chats are saved, and only the person who had one can see it. */
export function AskBuxa() {
  const [open, setOpen] = useState(false);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);
  // The list of earlier chats, while it is shown.
  const [chats, setChats] = useState<Chats | null>(null);
  const [replaced, setReplaced] = useState<string[]>([]);

  function newChat() {
    setChatId(null);
    setChats(null);
    setMessages([]);
  }

  async function reopen(id: string) {
    const entries = await openChatAction(id);
    setChats(null);
    if (entries) {
      setChatId(id);
      setMessages(entries.map(fromEntry));
    } else {
      newChat();
    }
  }

  function show() {
    setOpen(true);
    void assistantCapabilitiesAction().then(setCapabilities);
    // A draft may have been decided since the panel was last open, so the chat is read again.
    if (chatId) {
      void reopen(chatId);
    }
  }

  async function remove(id: string) {
    await deleteChatAction(id);
    if (id === chatId) {
      setChatId(null);
      setMessages([]);
    }
    setChats(await listChatsAction());
  }

  async function send(request: string) {
    const trimmed = request.trim();
    if (!trimmed || busy) {
      return;
    }
    setText('');
    setBusy(true);
    setMessages(now => [...now, { from: 'you', text: trimmed }]);
    const sent = await askAssistantAction(trimmed, chatId);
    setChatId(sent.chatId);
    setReplaced(now => [...now, ...sent.superseded]);
    setMessages(now => [...now, { from: 'assistant', outcome: sent.outcome }]);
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
                <Button type="button" size="sm" variant="ghost" onClick={newChat} disabled={busy}>
                  New chat
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-pressed={chats !== null}
                  disabled={busy}
                  onClick={() => {
                    if (chats) {
                      setChats(null);
                    } else {
                      void listChatsAction().then(setChats);
                    }
                  }}
                >
                  Chats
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
              {chats && (
                <div className="assistant-messages">
                  {chats.length === 0 && <p className="muted">No earlier chats.</p>}
                  <ul className="assistant-chats">
                    {chats.map(chat => (
                      <li key={chat.id}>
                        <Button type="button" size="sm" variant="ghost" onClick={() => void reopen(chat.id)}>
                          {chat.title}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          iconOnly
                          icon="x"
                          aria-label={`Delete chat: ${chat.title}`}
                          onClick={() => void remove(chat.id)}
                        />
                      </li>
                    ))}
                  </ul>
                  <p className="muted">Only you can see your chats. They are deleted after 30 days.</p>
                </div>
              )}
              {/* Kept mounted while the list shows, so a draft card keeps its edits. */}
              <div className="assistant-messages" aria-live="polite" hidden={chats !== null}>
                {messages.length === 0 && ready && (
                  <div className="assistant-starters">
                    {(capabilities.canCreate ? ADMIN_PROMPTS : OTHER_PROMPTS).map(prompt => (
                      <Button type="button" size="sm" key={prompt} onClick={() => void send(prompt)}>
                        {prompt}
                      </Button>
                    ))}
                  </div>
                )}
                {messages.map((message, i) => {
                  if (message.from === 'you') {
                    return (
                      <p className="assistant-you" key={i}>
                        {message.text}
                      </p>
                    );
                  }

                  return message.from === 'saved' ? (
                    <Saved key={`${chatId}-${i}`} entry={message.entry} replaced={replaced} />
                  ) : (
                    <Reply key={i} outcome={message.outcome} replaced={replaced} />
                  );
                })}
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

function Answer({ text, tools }: { text: string; tools: string[] }) {
  const read = [...new Set(tools.map(tool => READ_LABEL[tool] ?? tool))];

  return (
    <div className="assistant-reply">
      {read.length > 0 && <p className="assistant-read">✓ Read {new Intl.ListFormat('en').format(read)}</p>}
      <AnswerText text={text.trim() || 'No answer came back. Try asking again.'} />
    </div>
  );
}

function Reply({ outcome, replaced }: { outcome: AssistantOutcome; replaced: string[] }) {
  if (outcome.kind === 'plan') {
    return <PlanCard plan={outcome.plan} replaced={replaced.includes(outcome.plan.draftId)} />;
  }
  if (outcome.kind === 'answer') {
    return <Answer text={outcome.text} tools={outcome.results.map(result => result.tool)} />;
  }

  // Older one-change drafts are not offered in the app, so there is no card for them.
  return <p className="assistant-reply">{outcome.kind === 'draft' ? 'That is not available yet.' : outcome.message}</p>;
}

/** A saved reply. A draft shows where it stands now. */
function Saved({ entry, replaced }: { entry: Extract<ChatEntry, { from: 'assistant' }>; replaced: string[] }) {
  if (entry.kind === 'answer') {
    return <Answer text={entry.text} tools={entry.read} />;
  }
  if (entry.kind === 'hidden') {
    return <p className="muted">Hidden: your access has changed since this reply.</p>;
  }
  if (entry.kind === 'refused') {
    return <p className="assistant-reply">{entry.message}</p>;
  }
  if (entry.state === 'pending') {
    return <PlanCard plan={entry.plan} replaced={replaced.includes(entry.draftId)} />;
  }
  if (entry.state === 'created') {
    return <CreatedCard draftId={entry.draftId} created={entry.created} />;
  }

  return <p className="muted">{entry.message}</p>;
}
