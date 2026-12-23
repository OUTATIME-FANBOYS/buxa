'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import type { Area, Operation } from '@buxa/server/assistant';
import { ROUTES } from '@buxa/shared/config/routes';
import { Icon, Toggle } from '@/components/atoms';
import { Tag } from '@/components/elements';
import { setAssistantAction } from '@/actions/assistant';
import { ActivityList } from './ActivityList';
import type { AssistantSettingsView } from './activityRow';

/** Areas and what each can do, in the order shown. The server enforces the same list (assistant/switches). */
const AREA_ROWS: ReadonlyArray<{ area: Area; label: string; about: string; has: readonly Operation[] }> = [
  {
    area: 'sessions',
    label: 'Sessions and classes',
    about: 'Schedules, instructors, staffing gaps',
    has: ['read', 'create', 'change'],
  },
  { area: 'placement', label: 'Placement', about: 'Who is unplaced, group capacity', has: ['read', 'create'] },
  { area: 'groups', label: 'Groups and rooms', about: 'Groups, rooms, capacity', has: ['read', 'create', 'change'] },
  { area: 'attendance', label: 'Attendance', about: 'Who is on site, check-in times', has: ['read'] },
  {
    area: 'projects',
    label: 'Projects and boards',
    about: 'Tasks, due dates, owners',
    has: ['read', 'create', 'change'],
  },
  { area: 'people', label: 'Staff names', about: 'Names and roles', has: ['read'] },
  { area: 'reports', label: 'Reports', about: 'Existing summaries', has: ['read'] },
];
const OPERATIONS: ReadonlyArray<[Operation, string]> = [
  ['read', 'Read'],
  ['create', 'Create'],
  ['change', 'Change'],
];
const RECENT = 4;

/** The assistant's part of camp settings, for people with org:update. A refused save puts the switch back and says why. */
export function AssistantSettingsSection({ settings }: { settings: AssistantSettingsView }) {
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
  // With the assistant off for the camp, the rest keeps its settings but cannot be changed.
  const locked = pending || !state.enabled;
  const role = (key: 'admins' | 'teachers', on: boolean) => {
    const next = { ...state, [key]: on };
    save(next, { roles: { admins: next.admins, teachers: next.teachers } });
  };
  const roleCard = (key: 'admins' | 'teachers', label: string, whenOn: string) => (
    <div className={`assistant-role${state.enabled && state[key] ? ' on' : ''}`}>
      <div>
        <strong>{label}</strong>
        <span className="muted">{state[key] ? whenOn : 'Off'}</span>
      </div>
      <Toggle label={label} isSelected={state[key]} isDisabled={locked} onChange={on => role(key, on)} />
    </div>
  );
  const earlier = settings.activity.length - RECENT;

  return (
    <>
      <section id="assistant" className="panel settings-tile assistant-settings" aria-labelledby="assistant-heading">
        <div className="assistant-settings-head">
          <span className="assistant-logo">
            <Icon name="ask-buxa" size={32} />
          </span>
          <div>
            <h2 id="assistant-heading">Ask Buxa</h2>
            <p className="muted">The assistant for this camp</p>
          </div>
          <span className="assistant-connected">
            <Tag tone={settings.connected ? 'success' : 'warning'} glass>
              {settings.connected ? 'Connected' : 'No model provider connected'}
            </Tag>
          </span>
        </div>
        {message && (
          <p role="alert" className="assistant-error">
            {message}
          </p>
        )}
        <h3>Who can use it</h3>
        <div className="assistant-who">
          <div className={`assistant-role${state.enabled ? ' on' : ''}`}>
            <div>
              <strong>On for this camp</strong>
              <span className="muted">
                {state.enabled ? 'On' : 'Off'}
                {settings.isOwner ? '' : ' · only the owner can change this'}
              </span>
            </div>
            <Toggle
              label="On for this camp"
              isSelected={state.enabled}
              isDisabled={pending || !settings.isOwner}
              onChange={on => save({ ...state, enabled: on }, { enabled: on })}
            />
          </div>
          {roleCard('admins', 'Admins', 'Read and propose changes')}
          {roleCard('teachers', 'Teachers and staff', 'Only what their role allows')}
          <div className="assistant-role">
            <div>
              <strong>Parents</strong>
              <span className="muted">Not available yet</span>
            </div>
            <Tag dot={false} glass>
              Later
            </Tag>
          </div>
        </div>
        <div className="assistant-can">
          <h3>What it can do</h3>
          <span className="muted">Create and change always ask first</span>
        </div>
        <div className="table-wrap">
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
              {AREA_ROWS.map(({ area, label, about, has }) => (
                <tr key={area}>
                  <th scope="row">
                    {label}
                    <span className="muted">{about}</span>
                  </th>
                  {OPERATIONS.map(([operation, name]) => {
                    const key = `${area}.${operation}` as const;

                    return (
                      <td key={operation}>
                        {has.includes(operation) ? (
                          <Toggle
                            label={`${name} ${label.toLowerCase()}`}
                            isSelected={state.switches[key] ?? operation !== 'change'}
                            isDisabled={locked}
                            onChange={on =>
                              save(
                                { ...state, switches: { ...state.switches, [key]: on } },
                                { switches: { [key]: on } },
                              )
                            }
                          />
                        ) : (
                          <span className="muted" aria-hidden="true">
                            –
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="assistant-promises">
          <li>
            <Icon name="eye" size={16} />
            Sees only what the person can see
          </li>
          <li>
            <Icon name="check" size={16} />
            Saves nothing until they press the button
          </li>
          <li>
            <Icon name="ban" size={16} />
            Cannot delete or message parents
          </li>
        </ul>
      </section>
      <section className="panel settings-tile assistant-settings" aria-labelledby="assistant-activity-heading">
        <div className="assistant-can">
          <h2 id="assistant-activity-heading">Recent activity</h2>
          <span className="muted">Camp time</span>
        </div>
        {settings.activity.length === 0 ? (
          <p className="muted">Nothing yet.</p>
        ) : (
          <>
            <ActivityList rows={settings.activity.slice(0, RECENT)} />
            <Link className="assistant-all" href={ROUTES.assistantActivity}>
              {earlier > 0 ? `View ${earlier} earlier` : 'View all activity'}
            </Link>
          </>
        )}
      </section>
    </>
  );
}
