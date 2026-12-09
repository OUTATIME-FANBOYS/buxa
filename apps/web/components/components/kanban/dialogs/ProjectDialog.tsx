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

/**
 * Creates a project (a board) or edits one. Both save on the server. A save the server refuses or finds stale keeps the dialog open with
 * what the person typed; the notice says why. People are added and removed from the project's Share panel, not here: a new project
 * starts with its creator alone.
 */
export function ProjectDialog({ project, onClose }: { project?: Project; onClose: () => void }) {
  const router = useRouter();
  const { actions } = useStore();
  const { toast } = useUi();
  const [name, setName] = useState(project?.name ?? '');
  const [desc, setDesc] = useState(project?.description ?? '');
  const [deadline, setDeadline] = useState(project?.deadline ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [deadlineErr, setDeadlineErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      return setErr('Give the project a name.');
    }
    if (name.length > 120) {
      return setErr('Keep the name to 120 characters or fewer.');
    }
    if (!deadline) {
      return setDeadlineErr('Choose a deadline for the project.');
    }
    if (project) {
      const saved = await actions.updateBoard(project, {
        name: name.trim(),
        description: desc.trim(),
        deadline,
      });
      if (saved.kind === 'saved') {
        toast('Project updated');
        onClose();
      }

      return;
    }
    const saved = await actions.createBoard({
      name: name.trim(),
      description: desc.trim(),
      deadline,
    });
    if (saved.kind === 'saved') {
      router.push(boardPath(saved.value.id));
      toast('Project created');
      onClose();
    }
  };

  return (
    <Dialog title={project ? 'Edit project' : 'New project'} onClose={onClose}>
      <form onSubmit={e => void submit(e)} className="stack" noValidate>
        <TextField
          label="Name"
          isRequired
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
        <DatePicker
          label="Deadline"
          isRequired
          value={deadline}
          error={deadlineErr}
          onChange={value => {
            setDeadline(value ?? '');
            setDeadlineErr(null);
          }}
        />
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
