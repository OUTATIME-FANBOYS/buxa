'use client';

import { useState, type FormEvent } from 'react';
import { Button, SearchField, Select, TextField } from '@/components/atoms';
import { AGENT_NAMES, RULES, type Rule } from './sample';

/** The rules each agent follows. A person can search them and add one; here an added rule lasts until the page is left. */
export function AgentRules() {
  const [rules, setRules] = useState<readonly Rule[]>(RULES);
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [agent, setAgent] = useState(AGENT_NAMES[0]);
  const wanted = query.trim().toLowerCase();
  const shown = rules.filter(rule => `${rule.text} ${rule.agent}`.toLowerCase().includes(wanted));

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) {
      return;
    }
    setRules([...rules, { id: rules.length + 1, text: text.trim(), agent }]);
    setText('');
    setQuery('');
  };

  return (
    <div className="stack">
      <SearchField label="Search rules" value={query} onChange={setQuery} placeholder="Search rules or agents" />
      {shown.length === 0 ? (
        <p className="muted">No rule matches.</p>
      ) : (
        <ul className="panel agent-rules">
          {shown.map(rule => (
            <li key={rule.id}>
              <span>{rule.text}</span>
              <span className="muted">{rule.agent}</span>
            </li>
          ))}
        </ul>
      )}
      <form className="agent-add" onSubmit={add}>
        <TextField label="New rule" value={text} onChange={setText} maxLength={200} />
        <Select
          label="Agent that follows it"
          value={agent}
          onChange={value => value && setAgent(value)}
          options={AGENT_NAMES.map(name => ({ value: name, label: name }))}
        />
        <Button variant="secondary" type="submit">
          Add rule
        </Button>
      </form>
    </div>
  );
}
