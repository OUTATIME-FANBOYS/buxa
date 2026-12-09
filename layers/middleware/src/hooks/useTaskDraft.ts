'use client';

import { useEffect, useState } from 'react';
import type { Priority, Project, Task } from '@buxa/shared';
import { useStore } from '../providers/store';
import { useTaskDrawer } from '../providers/TaskDrawerContext';
import { datesError, newTaskErrors, titleError, type TaskFormErrors } from '@buxa/shared';
import { useUi } from '../providers/UiProvider';

/**
 * The drawer's form. A new task is held locally until "Create", which saves it on the server. An existing task is saved on each
 * change. A save that the server refuses shows a notice and keeps the field as typed; a stale save (a conflict) keeps the typed value
 * too, and the notice offers a reload. The field values are the person's own state, never replaced by the store. While the form is
 * open the store does not reload the board in the background, so a save never goes out against a task the store has replaced.
 * `projects` is the list the task may go to: one project for a board or a saved task, several when the person picks one.
 * With exactly one project it is preselected; otherwise no project is chosen until the person picks one (`project` is null).
 * Choosing a project resets the status to that project's first column.
 */
export function useTaskDraft(
  task: Task | null,
  projects: readonly Project[],
  defaults?: { columnId?: string; due?: string },
) {
  const { actions, me, holdRefresh } = useStore();
  const { toast } = useUi();
  const { openTask } = useTaskDrawer();
  useEffect(() => holdRefresh(), [holdRefresh]);
  const isNew = !task;
  const [title, setTitle] = useState(task?.title ?? '');
  const [desc, setDesc] = useState(task?.description ?? '');
  const [start, setStart] = useState(task?.start ?? '');
  const [due, setDue] = useState(task?.due ?? defaults?.due ?? '');
  const [boardId, setBoardId] = useState(task?.boardId ?? (projects.length === 1 ? projects[0].id : ''));
  const project = projects.find(p => p.id === boardId) ?? null;
  const [columnId, setColumnId] = useState(task?.columnId ?? defaults?.columnId ?? project?.columns[0]?.id ?? '');
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'medium');
  const [assignee, setAssignee] = useState(task?.assigneeId ?? me?.id ?? '');
  const [errs, setErrs] = useState<TaskFormErrors>({});

  const commitTitle = () => {
    if (!task) {
      return;
    }
    const err = titleError(title);
    setErrs(e => ({ ...e, title: err }));
    const t = title.trim();
    if (!err && t !== task.title) {
      void actions.updateTask(task, { title: t });
    }
  };
  const changeDates = (st: string, du: string, which: 'start' | 'due') => {
    setStart(st);
    setDue(du);
    const err = datesError(st, du);
    setErrs(e => ({ ...e, due: err }));
    if (!err && task) {
      void actions.updateTask(task, which === 'start' ? { start: st || null } : { due: du || null });
    }
  };
  const chooseProject = (id: string) => {
    const next = projects.find(p => p.id === id) ?? null;
    setBoardId(id);
    setColumnId(next?.columns[0]?.id ?? '');
    setErrs(e => ({ ...e, project: undefined }));
  };
  const create = async () => {
    const er = newTaskErrors({ title, start, due, hasProject: !!project });
    setErrs(er);
    if (!project || er.title || er.due) {
      return;
    }
    const saved = await actions.createTask(project.id, {
      columnId,
      title: title.trim(),
      description: desc.trim(),
      priority,
      assigneeId: assignee || null,
      start: start || null,
      due: due || null,
    });
    if (saved.kind === 'saved') {
      toast('Task created');
      openTask(saved.value.id);
    }
  };
  const clearTitleError = () => {
    if (errs.title) {
      setErrs(x => ({ ...x, title: undefined }));
    }
  };

  return {
    isNew,
    project,
    boardId,
    chooseProject,
    title,
    setTitle,
    desc,
    setDesc,
    start,
    due,
    columnId,
    setColumnId,
    priority,
    setPriority,
    assignee,
    setAssignee,
    errs,
    commitTitle,
    changeDates,
    create,
    clearTitleError,
  };
}
export type TaskDraft = ReturnType<typeof useTaskDraft>;
