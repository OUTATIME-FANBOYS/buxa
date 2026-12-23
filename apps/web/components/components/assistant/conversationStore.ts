'use client';

import { useSyncExternalStore } from 'react';
import type { AssistantOutcome, ChatEntry } from '@buxa/server/assistant';

export type Message =
  | { from: 'you'; text: string }
  | { from: 'assistant'; outcome: AssistantOutcome }
  // A saved message, from a chat that was read again.
  | { from: 'saved'; entry: Extract<ChatEntry, { from: 'assistant' }> };

export interface Conversation {
  /** The person and camp this belongs to. A change of either starts empty. */
  owner: string;
  chatId: string | null;
  messages: Message[];
  busy: boolean;
  /** Drafts replaced by a follow-up. */
  replaced: string[];
}

/**
 * The one conversation the side panel and the full page both show. It lives outside React so it survives a move between pages, and
 * only the chat's id is remembered across a reload: the messages are read again from the server.
 */
const KEY = 'buxa.assistant.chat';
const empty = (owner: string, chatId: string | null = null): Conversation => ({
  owner,
  chatId,
  messages: [],
  busy: false,
  replaced: [],
});
let state = empty('');
const listeners = new Set<() => void>();

function remember(owner: string, chatId: string | null) {
  try {
    if (chatId) {
      sessionStorage.setItem(KEY, JSON.stringify({ owner, chatId }));
    } else {
      sessionStorage.removeItem(KEY);
    }
  } catch {
    // Storage can be off; the chat is still in the list of earlier chats.
  }
}

function remembered(owner: string): string | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { owner?: string; chatId?: string } | null;

    return saved?.owner === owner ? (saved.chatId ?? null) : null;
  } catch {
    return null;
  }
}

/** Changes the conversation, unless it has moved to another person or camp since the change was asked for. */
export function update(owner: string, change: (now: Conversation) => Partial<Conversation>) {
  if (state.owner !== owner) {
    return;
  }
  state = { ...state, ...change(state) };
  remember(owner, state.chatId);
  listeners.forEach(listener => listener());
}

/** The conversation for this person and camp, starting or resuming it if needed. Call before reading it on a new screen. */
export function claim(owner: string): Conversation {
  if (state.owner !== owner) {
    state = empty(owner, remembered(owner));
    listeners.forEach(listener => listener());
  }

  return state;
}

export function useConversation(owner: string): Conversation {
  const current = useSyncExternalStore(
    listener => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );

  return current.owner === owner ? current : empty(owner);
}
