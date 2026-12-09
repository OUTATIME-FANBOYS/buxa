'use client';

import { useState } from 'react';
import { Menu, Popover } from '@/components/components';
import { Button, Icon } from '@/components/atoms';
import { useStore } from '@buxa/middleware/providers/providers';
import type { Project } from '@buxa/shared';

/*
 * Who is on a project, and what each one can do with it: a dropdown from the board's Share button. Each person is one row, with
 * their access on the right; the access menu marks the current choice and offers Remove. Admins and owners add people by
 * searching the camp. Everyone else sees the list. Each change saves straight away. The creator is always on the project and
 * always edits it, so their row is read-only.
 */

type Outcome = { kind: string; message?: string };

const ACCESS: { value: 'edit' | 'view'; label: string }[] = [
  { value: 'edit', label: 'Can edit' },
  { value: 'view', label: 'Can view' },
];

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
  const { actions, me, s } = useStore();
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
        width={340}
        label={`Share “${project.name}”`}
        className="share-pop"
      >
        <div className="buxa:grid buxa:gap-[var(--s3)] buxa:p-[var(--s3)]">
          {canManage && (
            <div className="buxa:flex buxa:gap-[var(--s2)]">
              <input
                type="search"
                aria-label="Add people from the camp"
                placeholder="Add people by name"
                value={query}
                onChange={e => setQuery(e.target.value)}
                className="buxa:flex-1 buxa:min-w-0 buxa:h-[32px] buxa:px-[var(--s3)] buxa:rounded-[var(--r-1)] buxa:border buxa:border-[var(--line-strong)] buxa:bg-[var(--surface)] buxa:text-[length:var(--fs-s)]"
              />
            </div>
          )}

          {matches.length > 0 && (
            <ul aria-label="Matching people" className="buxa:grid buxa:gap-[2px] buxa:list-none buxa:m-0 buxa:p-0">
              {matches.map(p => (
                <li
                  key={p.id}
                  className="buxa:flex buxa:items-center buxa:justify-between buxa:gap-[var(--s2)] buxa:px-[var(--s2)] buxa:py-[5px]"
                >
                  <span className="buxa:truncate">{p.name}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setQuery('');
                      void save(actions.addMember(project.id, p.id));
                    }}
                  >
                    Add
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <ul
            aria-label="People with access"
            className="buxa:grid buxa:gap-[var(--s2)] buxa:list-none buxa:m-0 buxa:p-0"
          >
            {members.map(m => {
              const isCreator = m.role === 'creator';
              const isMe = m.personId === me?.id;
              const current = ACCESS.find(a => a.value === m.access)?.label ?? 'Can view';

              return (
                <li key={m.personId} className="buxa:flex buxa:items-center buxa:gap-[var(--s2)]">
                  <span className="buxa:flex-1 buxa:min-w-0 buxa:truncate">
                    {m.name}
                    {isMe && <span className="field-hint"> (You)</span>}
                  </span>
                  {isCreator || !canManage ? (
                    <span className="field-hint">{isCreator ? 'Owner' : current}</span>
                  ) : (
                    <Menu
                      label={`Access for ${m.name}`}
                      align="end"
                      className="share-access"
                      trigger={
                        <>
                          {current}
                          <Icon name="down" size={13} />
                        </>
                      }
                      items={[
                        ...ACCESS.map(a => ({
                          label: a.label,
                          checked: m.access === a.value,
                          onSelect: () => void save(actions.setMemberAccess(project.id, m.personId, a.value)),
                        })),
                        { label: '', divider: true, onSelect() {} },
                        {
                          label: 'Remove',
                          icon: 'trash',
                          danger: true,
                          onSelect: () => void save(actions.removeMember(project.id, m.personId)),
                        },
                      ]}
                    />
                  )}
                </li>
              );
            })}
          </ul>

          <div className="buxa:flex buxa:items-start buxa:gap-[var(--s2)] buxa:border-t buxa:border-[var(--line)] buxa:pt-[var(--s3)]">
            <Icon name="users" size={15} />
            <div className="buxa:grid buxa:gap-[2px]">
              <span className="buxa:text-[length:var(--fs-s)] buxa:font-semibold">Only people on this project</span>
              <span className="buxa:text-[length:var(--fs-xs,12px)] buxa:text-[var(--text-3)]">
                Admins and owners can always see it.
              </span>
            </div>
          </div>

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
