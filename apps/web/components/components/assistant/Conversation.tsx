'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import type { AssistantOutcome, ChatEntry } from '@buxa/server/assistant';
import { Button, Icon, TextField } from '@/components/atoms';
import { Pill, Tag } from '@/components/elements';
import {
  askAssistantAction,
  assistantCapabilitiesAction,
  assistantStartAction,
  deleteChatAction,
  listChatsAction,
  openChatAction,
} from '@/actions/assistant';
import { AnswerText } from './AnswerText';
import { Orb } from './Orb';
import { StartScreen } from './StartScreen';
import { ChangeCard, ChangeRun } from './ChangeCard';
import { claim, update, useConversation, type Message } from './conversationStore';
import { pageContextOf, startPageOf } from './pageContext';
import { CreatedCard, PlanCard } from './PlanCard';

type Capabilities = NonNullable<Awaited<ReturnType<typeof assistantCapabilitiesAction>>>;
type Chats = Awaited<ReturnType<typeof listChatsAction>>;

const fromEntry = (entry: ChatEntry): Message =>
  entry.from === 'you' ? { from: 'you', text: entry.text } : { from: 'saved', entry };

const READ_LABEL: Record<string, string> = {
  'sessions.list': 'sessions',
  'classes.list': 'classes',
  'instructors.list': 'instructors',
  'rooms.list': 'rooms',
  'tasks.list': 'tasks',
  'tasks.get': 'a task',
  'tasks.due': 'due tasks',
  'staffing.gaps': 'classes without instructors',
  'groups.list': 'groups and rooms',
  'placement.summary': 'placement counts',
  'attendance.now': 'who is on site',
  'people.staff': 'staff',
  'reports.capacity': 'the capacity report',
};

/** Reads a saved chat into the conversation. A chat that is gone starts a new one. */
async function reopen(owner: string, chatId: string) {
  const entries = await openChatAction(chatId);
  update(owner, now =>
    now.busy
      ? {}
      : entries
        ? { chatId, messages: entries.map(fromEntry), replaced: [] }
        : { chatId: null, messages: [], replaced: [] },
  );
}

/** The conversation itself, shown in the side panel and on the full page. `owner` is the person and camp. */
export function Conversation({
  owner,
  title,
  actions,
  panel = false,
}: {
  owner: string;
  title: ReactNode;
  actions?: ReactNode;
  /** The side panel sits beside the camp's own header, so it leaves out the camp and role. */
  panel?: boolean;
}) {
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [start, setStart] = useState<Awaited<ReturnType<typeof assistantStartAction>>>(null);
  const [text, setText] = useState('');
  // The list of earlier chats, while it is shown.
  const [chats, setChats] = useState<Chats | null>(null);
  const { chatId, messages, busy, replaced } = useConversation(owner);
  const pathname = usePathname() ?? '';
  const viewing = pageContextOf(pathname);

  useEffect(() => {
    void assistantCapabilitiesAction().then(setCapabilities);
    // A draft may have been decided on another screen, so a saved chat is read again.
    const current = claim(owner);
    if (current.chatId && !current.busy) {
      void reopen(owner, current.chatId);
    }
  }, [owner]);

  useEffect(() => {
    void assistantStartAction(startPageOf(pathname) ?? undefined).then(setStart, () => setStart(null));
  }, [pathname]);

  function newChat() {
    setChats(null);
    update(owner, () => ({ chatId: null, messages: [], replaced: [] }));
  }

  async function open(id: string) {
    await reopen(owner, id);
    setChats(null);
  }

  async function remove(id: string) {
    await deleteChatAction(id);
    if (id === chatId) {
      update(owner, () => ({ chatId: null, messages: [], replaced: [] }));
    }
    setChats(await listChatsAction());
  }

  async function send(request: string) {
    const trimmed = request.trim();
    if (!trimmed || busy) {
      return;
    }
    setText('');
    // The reply would be out of sight behind the list of earlier chats.
    setChats(null);
    update(owner, now => ({ busy: true, messages: [...now.messages, { from: 'you', text: trimmed }] }));
    const page = viewing ? { sessionId: viewing.sessionId, boardId: viewing.boardId } : undefined;
    const sent = await askAssistantAction(trimmed, chatId, page).catch(() => null);
    update(owner, now => ({
      busy: false,
      chatId: sent ? sent.chatId : now.chatId,
      replaced: [...now.replaced, ...(sent?.superseded ?? [])],
      messages: [
        ...now.messages,
        {
          from: 'assistant',
          outcome: sent?.outcome ?? { kind: 'refused', message: 'That did not go through. Try again.' },
        },
      ],
    }));
  }

  const ready = capabilities?.enabled === true && capabilities.connected;

  return (
    <>
      <header className="assistant-head">
        <Orb />
        {title}
        {viewing ? (
          <Tag tone="neutral">{viewing.label}</Tag>
        ) : (
          !panel && start && <Pill tone="brand">{start.campName}</Pill>
        )}
        {!panel && start && (
          <Pill tone={`role-${start.roleKey}`} dot={false}>
            {start.role}
          </Pill>
        )}
        <span className="assistant-head-actions">
          <Button
            type="button"
            size="sm"
            variant="glass"
            icon="plus"
            className="button-reveal"
            aria-label="New chat"
            onClick={newChat}
            disabled={busy}
          >
            <span className="button-reveal__label">New chat</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="glass"
            icon="clock"
            className="button-reveal"
            aria-label="History"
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
            <span className="button-reveal__label">History</span>
          </Button>
          {actions}
        </span>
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
        <div className="assistant-messages assistant-history">
          <h2>Earlier chats</h2>
          {chats.length === 0 && <p className="muted">No earlier chats.</p>}
          <ul className="assistant-chats">
            {chats.map(chat => (
              <li key={chat.id}>
                <Button type="button" size="sm" variant="ghost" onClick={() => void open(chat.id)}>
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
        {messages.length === 0 && ready && start && (
          <StartScreen start={start} firstName={start.firstName} onAsk={prompt => void send(prompt)} />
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
        className="assistant-composer"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void send(text);
        }}
      >
        <p className="assistant-note">{start?.note ?? 'Ask Buxa uses AI. You confirm any changes.'}</p>
        <div className="assistant-box">
          <div className="assistant-ask">
            <TextField
              label="Message"
              hideLabel
              placeholder={start?.placeholder ?? 'Ask, or say what to change'}
              value={text}
              onChange={setText}
              isDisabled={!ready}
            />
            <Button variant="primary" iconOnly icon="arrowUp" aria-label="Send" disabled={!ready || busy} />
          </div>
          {chats === null && messages.length === 0 && ready && start && start.chips.length > 0 && (
            <div className="assistant-chips">
              {start.chips.map(chip => (
                <Button type="button" size="sm" variant="glass" key={chip.label} onClick={() => void send(chip.prompt)}>
                  <Icon name={chip.icon} size={16} />
                  {chip.label}
                </Button>
              ))}
            </div>
          )}
        </div>
      </form>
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
  if (outcome.kind === 'plans') {
    return (
      <>
        {outcome.plans.map(plan => (
          <PlanCard key={plan.draftId} plan={plan} replaced={replaced.includes(plan.draftId)} />
        ))}
        {outcome.problems.map((problem, i) => (
          <p className="assistant-reply" key={i}>
            {problem}
          </p>
        ))}
      </>
    );
  }
  if (outcome.kind === 'change') {
    return <ChangeCard change={outcome.change} replaced={replaced.includes(outcome.change.draftId)} />;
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
  if (entry.kind === 'change') {
    if (entry.state === 'pending') {
      return <ChangeCard change={entry.change} replaced={replaced.includes(entry.draftId)} paused={entry.run} />;
    }

    return entry.state === 'applied' ? (
      <ChangeRun draftId={entry.draftId} run={entry.run} undoUntil={entry.undoUntil} />
    ) : (
      <p className="muted">{entry.message}</p>
    );
  }
  if (entry.state === 'pending') {
    return <PlanCard plan={entry.plan} replaced={replaced.includes(entry.draftId)} />;
  }
  if (entry.state === 'created') {
    return <CreatedCard draftId={entry.draftId} created={entry.created} />;
  }

  return <p className="muted">{entry.message}</p>;
}
