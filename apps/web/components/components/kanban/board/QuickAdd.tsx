'use client';

import { useState } from 'react';
import type { Column, Project } from '@buxa/shared';
import { useStore } from '@buxa/middleware/providers/providers';
import { Button } from '@/components/atoms';

export function QuickAdd({ project, column, onDone }: { project: Project; column: Column; onDone: () => void }) {
  const { actions, me } = useStore();
  const [v, setV] = useState('');
  const [err, setErr] = useState('');
  const submit = async () => {
    const t = v.trim();
    if (!t) {
      return setErr('Add a title first.');
    }
    if (t.length > 140) {
      return setErr('Keep titles under 140 characters.');
    }
    const saved = await actions.createTask(project.id, {
      columnId: column.id,
      title: t,
      assigneeId: me?.id ?? null,
    });
    if (saved.kind === 'saved') {
      setV('');
      setErr('');
    }
  };

  return (
    <div className="quick-add">
      <textarea
        autoFocus
        rows={2}
        value={v}
        placeholder="What needs doing?"
        aria-label={`New task in ${column.name}`}
        aria-invalid={!!err}
        onChange={e => {
          setV(e.target.value);
          setErr('');
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void submit();
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            onDone();
          }
        }}
      />
      {err && (
        <span className="field-error" role="alert">
          {err}
        </span>
      )}
      <div className="row">
        <Button
          variant="primary"
          size="sm"
          className="button-reveal"
          icon="plus"
          aria-label="Add"
          onClick={() => void submit()}
        >
          <span className="button-reveal__label">Add</span>
        </Button>
        <Button variant="ghost" size="sm" className="button-reveal" icon="check" aria-label="Done" onClick={onDone}>
          <span className="button-reveal__label">Done</span>
        </Button>
        <span className="muted small grow" style={{ textAlign: 'right' }}>
          Enter to add
        </span>
      </div>
    </div>
  );
}
