'use client';

import { useEffect, useState } from 'react';
import type { ActionOutcome } from '@buxa/shared';
import { searchPeopleAction } from '@/actions/attendance';
import type { PersonCard } from '@buxa/shared';
import { Button, SearchField } from '@/components/atoms';
import { Avatar, Pill } from '@/components/elements';
import { CAMP_ROLE_LABELS } from '@buxa/domain';
import { StatusPill } from './StatusPill';
import { attendanceDisplayName } from '@buxa/shared';

const DEBOUNCE_MS = 200;

/** What the last search answered, and for which query. A result for an older query is simply not shown. */
interface Answer {
  query: string;
  outcome: ActionOutcome<PersonCard[]>;
}

/** Type-ahead name search. Results are people with their status in words; choosing one puts them in the result panel. */
export function NameSearch({
  onPick,
  selectedId = null,
}: {
  onPick: (card: PersonCard) => void;
  selectedId?: string | null;
}) {
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const trimmed = query.trim();

  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(() => {
      void searchPeopleAction({ query: trimmed }).then(outcome => {
        if (current) {
          setAnswer({ query: trimmed, outcome });
        }
      });
    }, DEBOUNCE_MS);

    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [trimmed]);

  const current = answer?.query === trimmed ? answer.outcome : null;

  return (
    <div className="name-search">
      <SearchField
        aria-label="Find by name"
        placeholder="Search by name"
        value={query}
        onChange={setQuery}
        inputProps={{
          // Enter takes the first match, which moves focus to Check in: a second Enter checks them in.
          onKeyDown: event => {
            const first = current?.kind === 'ok' ? current.value[0] : undefined;
            if (event.key === 'Enter' && trimmed !== '' && first) {
              event.preventDefault();
              onPick(first);
            }
          },
        }}
      />
      <SearchStatus trimmed={trimmed} current={current} />
      <ul id="name-results" className="name-results">
        {trimmed !== '' &&
          current?.kind === 'ok' &&
          current.value.map(card => {
            const name = attendanceDisplayName(card.person);

            return (
              <li key={card.person.id}>
                <Button
                  variant="ghost"
                  className={`name-result${card.person.id === selectedId ? ' name-result--selected' : ''}`}
                  aria-current={card.person.id === selectedId || undefined}
                  onClick={() => onPick(card)}
                >
                  <Avatar user={{ name }} size={44} />
                  <span className="name-result-name">
                    <Marked text={name} query={trimmed} />
                    <span className="muted small">{detailOf(card)}</span>
                  </span>
                  {card.onSiteSince && <Pill tone="warn">On site</Pill>}
                  <StatusPill status={card.person.status} />
                </Button>
              </li>
            );
          })}
      </ul>
    </div>
  );
}

/** Household and roles, as far as this person may see them. */
function detailOf(card: PersonCard): string {
  const household = card.family === null ? 'No household' : card.family?.name;

  return [household, ...card.person.roles.map(role => CAMP_ROLE_LABELS[role])].filter(Boolean).join(' · ');
}

/** The name with the part that matched the search picked out. */
function Marked({ text, query }: { text: string; query: string }) {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) {
    return <span>{text}</span>;
  }

  return (
    <span>
      {text.slice(0, at)}
      <mark className="name-mark">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </span>
  );
}

function SearchStatus({ trimmed, current }: { trimmed: string; current: ActionOutcome<PersonCard[]> | null }) {
  if (trimmed === '') {
    return null;
  }
  if (current === null) {
    return (
      <p className="muted small" role="status">
        Searching.
      </p>
    );
  }
  if (current.kind !== 'ok') {
    return (
      <p className="field-error" role="alert">
        {current.message}
      </p>
    );
  }
  if (current.value.length === 0) {
    return (
      <p className="muted small" role="status">
        No one matches “{trimmed}”.
      </p>
    );
  }

  return (
    <p className="muted small" role="status">
      {current.value.length} found.
    </p>
  );
}
