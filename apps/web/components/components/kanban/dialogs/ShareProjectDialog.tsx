'use client';

import { useState } from 'react';
import { Dialog } from '@/components/components';
import { Button, Icon, Select } from '@/components/atoms';
import { useStore } from '@buxa/middleware/providers/providers';
import type { Project } from '@buxa/shared';
import { ProjectMemberPicker, type PickerPerson } from './ProjectMemberPicker';

/*
 * Who is on a project, and what each one can do with it. Opened from the board page. Only an admin or owner of the camp may add or
 * remove people or change access: everyone else sees the list. Each change saves straight away and the list shows what was saved.
 * The creator is always on the project and always edits it, so their row cannot be changed or removed.
 */

const ACCESS_OPTIONS = [
  { value: 'edit', label: 'Can edit' },
  { value: 'view', label: 'Can view' },
];

export function ShareProjectDialog({
  project,
  canManage,
  onClose,
}: {
  project: Project;
  /** True for a camp admin or owner. Anyone else sees the people and their access, read-only. */
  canManage: boolean;
  onClose: () => void;
}) {
  const { actions, s } = useStore();
  const [err, setErr] = useState<string | null>(null);
  const people: PickerPerson[] = s.people.map(p => ({ id: p.id, name: p.name }));
  const members = s.members[project.id] ?? [];
  const creatorId = members.find(m => m.role === 'creator')?.personId ?? '';
  const memberIds = members.map(m => m.personId);

  /** Adds the people newly picked and removes the ones unpicked. The creator is never removed. */
  const onPick = async (ids: string[]) => {
    setErr(null);
    const before = new Set(memberIds);
    const after = new Set(ids);
    for (const id of people.map(p => p.id)) {
      if (before.has(id) === after.has(id) || id === creatorId) {
        continue;
      }
      const saved = after.has(id)
        ? await actions.addMember(project.id, id)
        : await actions.removeMember(project.id, id);
      if (saved.kind === 'refused') {
        setErr(saved.message);
      }
    }
  };

  const onAccess = async (personId: string, access: string | null) => {
    if (access !== 'edit' && access !== 'view') {
      return;
    }
    setErr(null);
    const saved = await actions.setMemberAccess(project.id, personId, access);
    if (saved.kind === 'refused') {
      setErr(saved.message);
    }
  };

  const onRemove = async (personId: string) => {
    setErr(null);
    const saved = await actions.removeMember(project.id, personId);
    if (saved.kind === 'refused') {
      setErr(saved.message);
    }
  };

  return (
    <Dialog title={`Share “${project.name}”`} onClose={onClose}>
      <div className="stack">
        {canManage && creatorId !== '' && (
          <ProjectMemberPicker
            people={people}
            creatorId={creatorId}
            selectedIds={memberIds}
            onChange={ids => void onPick(ids)}
          />
        )}

        <div className="stack" aria-label="People with access">
          <span className="field-label">People with access</span>
          {members.map(m => {
            const isCreator = m.role === 'creator';

            return (
              <div key={m.personId} className="row-between">
                <span>
                  {m.name}
                  {isCreator && <span className="field-hint"> · Owner</span>}
                </span>
                <span className="row">
                  {isCreator || !canManage ? (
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
                        onChange={value => void onAccess(m.personId, value)}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${m.name}`}
                        onClick={() => void onRemove(m.personId)}
                      >
                        <Icon name="trash" size={15} />
                      </Button>
                    </>
                  )}
                </span>
              </div>
            );
          })}
        </div>

        <div className="stack">
          <span className="field-label">General access</span>
          <span className="field-hint">
            Only the people on this project can see it. Admins and owners can always see it.
          </span>
        </div>

        {err && (
          <p className="field-error" role="status">
            {err}
          </p>
        )}
      </div>
    </Dialog>
  );
}
