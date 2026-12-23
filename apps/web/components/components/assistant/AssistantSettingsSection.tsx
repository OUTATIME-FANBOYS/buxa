'use client';

import { useState, useTransition } from 'react';
import type { AssistantSettings, Area, Operation } from '@buxa/server/assistant';
import { Checkbox, Icon } from '@/components/atoms';
import { Tag } from '@/components/elements';
import { setAssistantAction } from '@/actions/assistant';
import { activityRow } from './activityRow';

/** Areas and what each can do, in the order shown. The server enforces the same list (assistant/switches). */
const AREA_ROWS: ReadonlyArray<{ area: Area; label: string; has: readonly Operation[] }> = [
  { area: 'sessions', label: 'Sessions and classes', has: ['read', 'create', 'change'] },
  { area: 'placement', label: 'Placement', has: ['read', 'create'] },
  { area: 'groups', label: 'Groups and rooms', has: ['read', 'create', 'change'] },
  { area: 'attendance', label: 'Attendance', has: ['read'] },
  { area: 'projects', label: 'Projects and boards', has: ['read', 'create', 'change'] },
  { area: 'people', label: 'Staff names', has: ['read'] },
  { area: 'reports', label: 'Reports', has: ['read'] },
];
const OPERATIONS: ReadonlyArray<[Operation, string]> = [
  ['read', 'Read'],
  ['create', 'Create'],
  ['change', 'Change'],
];
const SHOWN = 3;

/** The assistant's section of camp settings, for people with org:update. A refused save puts the box back and says why. */
export function AssistantSettingsSection({ settings }: { settings: AssistantSettings }) {
  const [state, setState] = useState({ enabled: settings.enabled, ...settings.roles, switches: settings.switches });
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save(next: typeof state, input: Parameters<typeof setAssistantAction>[0]) {
    const before = state;
    setState(next);
    setMessage(null);
    startTransition(async () => {
      const result = await setAssistantAction(input);
      if (!result.ok) {
        setState(before);
        setMessage(result.message);
      }
    });
  }
  const role = (key: 'admins' | 'teachers', on: boolean) => {
    const next = { ...state, [key]: on };
    save(next, { roles: { admins: next.admins, teachers: next.teachers } });
  };
  const rows = settings.activity.map((row, i) => ({ key: i, ...activityRow(row) }));
  const table = (shown: typeof rows) => (
    <table className="table">
      <thead>
        <tr>
          <th>Time</th>
          <th>Person</th>
          <th>Area</th>
          <th>Action</th>
          <th>Result</th>
        </tr>
      </thead>
      <tbody>
        {shown.map(row => (
          <tr key={row.key}>
            <td>{row.time}</td>
            <td>{row.person}</td>
            <td>{row.area}</td>
            <td>{row.action}</td>
            <td>{row.result}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <section id="assistant" className="panel settings-tile assistant-settings" aria-labelledby="assistant-heading">
      <div className="row">
        <h2 id="assistant-heading" className="assistant-title">
          <Icon name="ask-buxa" size={20} />
          Ask Buxa
        </h2>
        {settings.connected ? (
          <Tag tone="success">Connected</Tag>
        ) : (
          <Tag tone="warning">No model provider connected</Tag>
        )}
      </div>
      <Checkbox
        isSelected={state.enabled}
        isDisabled={pending || !settings.isOwner}
        onChange={on => save({ ...state, enabled: on }, { enabled: on })}
      >
        On for this camp{settings.isOwner ? '' : ' (only the owner can change this)'}
      </Checkbox>
      <div className="row" role="group" aria-label="Who can use it">
        <Checkbox isSelected={state.admins} isDisabled={pending} onChange={on => role('admins', on)}>
          Admins
        </Checkbox>
        <Checkbox isSelected={state.teachers} isDisabled={pending} onChange={on => role('teachers', on)}>
          Teachers and staff
        </Checkbox>
        <Checkbox isSelected={false} isDisabled>
          Parents (not available yet)
        </Checkbox>
      </div>
      <div className="assistant-scroll">
        <table className="table assistant-switches">
          <thead>
            <tr>
              <th>Area</th>
              {OPERATIONS.map(([, label]) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {AREA_ROWS.map(({ area, label, has }) => (
              <tr key={area}>
                <th scope="row">{label}</th>
                {OPERATIONS.map(([operation, name]) => {
                  const key = `${area}.${operation}` as const;

                  return (
                    <td key={operation}>
                      {has.includes(operation) && (
                        <Checkbox
                          isSelected={state.switches[key] ?? operation !== 'change'}
                          isDisabled={pending}
                          onChange={on =>
                            save({ ...state, switches: { ...state.switches, [key]: on } }, { switches: { [key]: on } })
                          }
                        >
                          <span className="sr-only">
                            {name} {label.toLowerCase()}
                          </span>
                        </Checkbox>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        It sees only what the person can see and saves nothing until they press the button. It cannot delete or message
        parents.
      </p>
      {message && (
        <p role="alert" className="assistant-error">
          {message}
        </p>
      )}
      <h3>Recent activity</h3>
      {rows.length === 0 ? (
        <p className="muted">Nothing yet.</p>
      ) : (
        <div className="assistant-scroll">
          {table(rows.slice(0, SHOWN))}
          {rows.length > SHOWN && (
            <details>
              <summary>{rows.length - SHOWN} earlier</summary>
              {table(rows.slice(SHOWN))}
            </details>
          )}
        </div>
      )}
    </section>
  );
}
