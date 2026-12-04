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

export function ProjectDialog({ project, onClose }: { project?: Project; onClose: () => void }) {
  const router = useRouter();
  const { actions, workspace, me, members } = useStore();
  const { toast } = useUi();
  const [name, setName] = useState(project?.name ?? '');
  const [desc, setDesc] = useState(project?.description ?? '');
  const [deadline, setDeadline] = useState(project?.deadline ?? '');
  // The people picked besides the creator. The creator is always a member, so they are added on save and never listed here.
  const [picked, setPicked] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  // Automated accounts (agents) are not people to pick. The creator is kept even if they were ever an agent, so they stay listed and locked.
  const people: PickerPerson[] = (members ?? [])
    .filter(m => !m.user.agent || m.userId === me?.id)
    .map(m => ({ id: m.userId, name: m.user.name }));
  const creatorId = me?.id ?? '';
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      return setErr('Give the project a name.');
    }
    if (name.length > 60) {
      return setErr('Keep the name under 60 characters.');
    }
    if (project) {
      actions.updateProject(project.id, {
        name: name.trim(),
        description: desc.trim(),
        deadline: deadline || undefined,
      });
      toast('Project updated');
    } else if (workspace) {
      const memberIds = [...new Set([creatorId, ...picked].filter(id => id !== ''))];
      const id = actions.createProject(workspace.id, name.trim(), desc.trim(), deadline || undefined, memberIds);
      router.push(boardPath(id));
      toast('Project created');
    }
    onClose();
  };

  return (
    <Dialog title={project ? 'Edit project' : 'New project'} onClose={onClose}>
      <form onSubmit={submit} className="stack" noValidate>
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
            maxLength={300}
            placeholder="What is this project for?"
          />
        </Field>
        <DatePicker label="Deadline" value={deadline} onChange={value => setDeadline(value ?? '')} />
        {!project && creatorId !== '' && (
          <ProjectMemberPicker people={people} creatorId={creatorId} selectedIds={picked} onChange={setPicked} />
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
