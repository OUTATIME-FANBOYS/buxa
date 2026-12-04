'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/components/components';
import { Field } from '@/components/elements';
import { DatePicker, TextField, Button } from '@/components/atoms';
import { useUi } from '@buxa/middleware/providers/UiProvider';
import { boardPath } from '@/config/routes';
import { useStore } from '@buxa/middleware/providers/providers';
import type { Project } from '@buxa/shared';
import { ProjectMemberPicker, type PickerPerson } from './ProjectMemberPicker';

/**
 * Creates a project (a board) or edits one. Both save on the server. A save the server refuses or finds stale keeps the dialog open with
 * what the person typed; the notice says why. On a project, the members can be changed as well: each change saves straight away.
 */
export function ProjectDialog({ project, onClose }: { project?: Project; onClose: () => void }) {
  const router = useRouter();
  const { actions, s, me } = useStore();
  const { toast } = useUi();
  const [name, setName] = useState(project?.name ?? '');
  const [desc, setDesc] = useState(project?.description ?? '');
  const [deadline, setDeadline] = useState(project?.deadline ?? '');
  // The people picked besides the creator, for a new project. The creator is always a member, so they are never listed here.
  const [picked, setPicked] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const people: PickerPerson[] = s.people.map(p => ({ id: p.id, name: p.name }));
  const creatorId = me?.id ?? '';
  const memberList = project ? (s.members[project.id] ?? []) : [];
  const projectCreator = memberList.find(m => m.role === 'creator')?.personId ?? creatorId;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      return setErr('Give the project a name.');
    }
    if (name.length > 120) {
      return setErr('Keep the name to 120 characters or fewer.');
    }
    if (project) {
      const saved = await actions.updateBoard(project, {
        name: name.trim(),
        description: desc.trim(),
        deadline: deadline || null,
      });
      if (saved.kind === 'saved') {
        toast('Project updated');
        onClose();
      }

      return;
    }
    const memberIds = [...new Set([creatorId, ...picked].filter(id => id !== ''))].filter(id => id !== creatorId);
    const saved = await actions.createBoard({
      name: name.trim(),
      description: desc.trim(),
      deadline: deadline || null,
      memberIds,
    });
    if (saved.kind === 'saved') {
      router.push(boardPath(saved.value.id));
      toast('Project created');
      onClose();
    }
  };

  /** Adds or removes one person on an existing project. Each change is saved on the server, and the picker shows the saved list. */
  const toggleMember = async (personId: string, on: boolean) => {
    if (!project) {
      return;
    }
    if (on) {
      await actions.addMember(project.id, personId);
    } else {
      await actions.removeMember(project.id, personId);
    }
  };

  return (
    <Dialog title={project ? 'Edit project' : 'New project'} onClose={onClose}>
      <form onSubmit={e => void submit(e)} className="stack" noValidate>
        <TextField
          label="Name"
          error={err}
          value={name}
          onChange={value => {
            setName(value);
            setErr(null);
          }}
          autoFocus
          placeholder="e.g. Summer 2028 Registration"
        />
        <Field label="Description">
          <textarea
            rows={3}
            value={desc}
            onChange={e => setDesc(e.target.value)}
            maxLength={2000}
            placeholder="What is this project for?"
          />
        </Field>
        <DatePicker label="Deadline" value={deadline} onChange={value => setDeadline(value ?? '')} />
        {!project && creatorId !== '' && (
          <ProjectMemberPicker people={people} creatorId={creatorId} selectedIds={picked} onChange={setPicked} />
        )}
        {project && projectCreator !== '' && (
          <ProjectMemberPicker
            people={people}
            creatorId={projectCreator}
            selectedIds={memberList.map(m => m.personId)}
            onChange={ids => {
              const before = new Set(memberList.map(m => m.personId));
              const after = new Set(ids);
              for (const id of people.map(p => p.id)) {
                if (before.has(id) !== after.has(id) && id !== projectCreator) {
                  void toggleMember(id, after.has(id));
                }
              }
            }}
          />
        )}
        <div className="row-end">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={project ? 'save' : 'plus'}>
            {project ? 'Save' : 'Create project'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
