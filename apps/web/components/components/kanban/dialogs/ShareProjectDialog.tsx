'use client';

import { useState } from 'react';
import { Popover } from '@/components/components';
import { Button, Select } from '@/components/atoms';
import { useStore } from '@buxa/middleware/providers/providers';
import type { Project } from '@buxa/shared';

/*
 * Who is on a project, and what each one can do with it. A small dropdown from the board's Share button, in the style of a
 * document's share menu: each person appears once, with their access on the same row. Admins and owners add people by
 * searching the camp; everyone else sees the list. Each change saves straight away. The creator is always on the project and
 * always edits it, so their row cannot be changed or removed.
 */

const ACCESS_OPTIONS = [
  { value: 'edit', label: 'Can edit' },
  { value: 'view', label: 'Can view' },
];

type Outcome = { kind: string; message?: string };

export function ShareProjectDialog({
  project,
  canManage,
  anchor,
  onClose,
}: {
  project: Project;
  /** True for a camp admin or owner. Anyone else sees the people and their access, read-only. */
  canManage: boolean;
  /** The Share button. The dropdown opens under it. */
  anchor: HTMLElement | null;
  onClose: () => void;
}) {
  const { actions, s } = useStore();
  const [query, setQuery] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const members = s.members[project.id] ?? [];
  const onProject = new Set(members.map(m => m.personId));
  const needle = query.trim().toLowerCase();
  const matches =
    canManage && needle !== ''
      ? s.people.filter(p => !onProject.has(p.id) && p.name.toLowerCase().includes(needle)).slice(0, 6)
      : [];

  /** Runs one save and shows the server's reason when it refuses. */
  const save = async (pending: Promise<Outcome>) => {
    setErr(null);
    const saved = await pending;
    if (saved.kind === 'refused') {
      setErr(saved.message ?? 'That did not save.');
    }
  };

  return (
    anchor && (
      <Popover
        anchor={anchor}
        onClose={onClose}
        align="end"
        width={320}
        label={`Share “${project.name}”`}
        className="share-pop"
      >
        <div className="buxa:grid buxa:gap-[var(--s3)] buxa:p-[var(--s3)]">
          {canManage && (
            <input
              type="search"
              aria-label="Add people from the camp"
              placeholder="Add people"
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="buxa:h-[32px] buxa:px-[var(--s3)] buxa:rounded-[var(--r-1)] buxa:border buxa:border-[var(--line-strong)] buxa:bg-[var(--surface)] buxa:text-[length:var(--fs-s)]"
            />
          )}

          {matches.length > 0 && (
            <div className="buxa:grid buxa:gap-[var(--s1)]">
              <span className="field-label">Add to project</span>
              <ul aria-label="Matching people" className="buxa:grid buxa:gap-[2px] buxa:list-none buxa:m-0 buxa:p-0">
                {matches.map(p => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="buxa:flex buxa:w-full buxa:items-center buxa:justify-between buxa:text-left buxa:px-[var(--s2)] buxa:py-[5px] buxa:rounded-[var(--r-1)] buxa:hover:bg-[var(--hover)]"
                      onClick={() => {
                        setQuery('');
                        void save(actions.addMember(project.id, p.id));
                      }}
                    >
                      <span>{p.name}</span>
                      <span className="buxa:text-[length:var(--fs-s)] buxa:font-semibold buxa:text-[var(--accent)]">
                        Add
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="buxa:grid buxa:gap-[var(--s1)]">
            <span className="field-label">On this project</span>
            <ul
              aria-label="People with access"
              className="buxa:grid buxa:gap-[var(--s2)] buxa:list-none buxa:m-0 buxa:p-0"
            >
              {members.map(m => {
                const isCreator = m.role === 'creator';
                const readOnly = isCreator || !canManage;

                return (
                  <li key={m.personId} className="buxa:flex buxa:items-center buxa:gap-[var(--s2)]">
                    <span className="buxa:flex-1 buxa:min-w-0 buxa:truncate">
                      {m.name}
                      {isCreator && <span className="field-hint"> · Owner</span>}
                    </span>
                    {readOnly ? (
                      <span className="field-hint">
                        {isCreator ? 'Always edits' : m.access === 'edit' ? 'Can edit' : 'Can view'}
                      </span>
                    ) : (
                      <>
                        <Select
                          label={`Access for ${m.name}`}
                          hideLabel
                          options={ACCESS_OPTIONS}
                          value={m.access}
                          onChange={value => {
                            if (value === 'edit' || value === 'view') {
                              void save(actions.setMemberAccess(project.id, m.personId, value));
                            }
                          }}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          iconOnly
                          icon="trash"
                          aria-label={`Remove ${m.name}`}
                          onClick={() => void save(actions.removeMember(project.id, m.personId))}
                        />
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <p className="buxa:m-0 buxa:text-[length:var(--fs-xs,12px)] buxa:text-[var(--text-3)]">
            Only the people here can see this project. Admins and owners always can.
          </p>

          {err && (
            <p className="field-error" role="status">
              {err}
            </p>
          )}
        </div>
      </Popover>
    )
  );
}
