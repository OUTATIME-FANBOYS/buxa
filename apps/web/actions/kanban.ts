'use server';

import { createBoardAction as createBoardActionImpl } from '@buxa/server/composers/operations/kanban/createBoardAction';
import {
  createColumnAction as createColumnActionImpl,
  updateColumnAction as updateColumnActionImpl,
  moveColumnAction as moveColumnActionImpl,
  deleteColumnAction as deleteColumnActionImpl,
  restoreColumnAction as restoreColumnActionImpl,
} from '@buxa/server/composers/operations/kanban/columnActions';
import {
  updateBoardAction as updateBoardActionImpl,
  deleteBoardAction as deleteBoardActionImpl,
} from '@buxa/server/composers/operations/kanban/boardActions';
import {
  createTaskAction as createTaskActionImpl,
  updateTaskAction as updateTaskActionImpl,
  moveTaskAction as moveTaskActionImpl,
  deleteTaskAction as deleteTaskActionImpl,
  restoreTaskAction as restoreTaskActionImpl,
} from '@buxa/server/composers/operations/kanban/taskActions';
import {
  addCommentAction as addCommentActionImpl,
  addSubtaskAction as addSubtaskActionImpl,
  toggleSubtaskAction as toggleSubtaskActionImpl,
} from '@buxa/server/composers/operations/kanban/taskDetailActions';
import { loadBoards as loadBoardsImpl } from '@buxa/server/composers/operations/kanban/loadBoards';
import { loadCampPeople as loadCampPeopleImpl } from '@buxa/server/composers/operations/kanban/loadCampPeople';
import { loadBoard as loadBoardImpl } from '@buxa/server/composers/operations/kanban/loadBoard';
import { generateProjectSummaryAction as generateProjectSummaryActionImpl } from '@buxa/server/composers/operations/projectSummary/summaryActions';
import { loadProjectSummaries as loadProjectSummariesImpl } from '@buxa/server/composers/operations/projectSummary/loadProjectSummaries';
import { loadActivity as loadActivityImpl } from '@buxa/server/composers/operations/kanban/loadActivity';
import { loadBoardChanges as loadBoardChangesImpl } from '@buxa/server/composers/operations/kanban/loadBoardChanges';
import {
  loadProjectMembers as loadProjectMembersImpl,
  addProjectMemberAction as addProjectMemberActionImpl,
  removeProjectMemberAction as removeProjectMemberActionImpl,
  setProjectMemberAccessAction as setProjectMemberAccessActionImpl,
} from '@buxa/server/composers/operations/kanban/projectMemberActions';

// Server action wrappers for the staff board. Client components import this module, never @buxa/server. Next.js allows only async
// functions to be exported from a 'use server' file, so each composer is wrapped rather than re-exported.

export async function loadBoards() {
  return loadBoardsImpl();
}

export async function loadCampPeople() {
  return loadCampPeopleImpl();
}

export async function loadBoard(...args: Parameters<typeof loadBoardImpl>) {
  return loadBoardImpl(...args);
}

export async function loadActivity(...args: Parameters<typeof loadActivityImpl>) {
  return loadActivityImpl(...args);
}

export async function loadBoardChanges(...args: Parameters<typeof loadBoardChangesImpl>) {
  return loadBoardChangesImpl(...args);
}

export async function createBoardAction(...args: Parameters<typeof createBoardActionImpl>) {
  return createBoardActionImpl(...args);
}

export async function loadProjectMembers(...args: Parameters<typeof loadProjectMembersImpl>) {
  return loadProjectMembersImpl(...args);
}

export async function addProjectMemberAction(...args: Parameters<typeof addProjectMemberActionImpl>) {
  return addProjectMemberActionImpl(...args);
}

export async function setProjectMemberAccessAction(...args: Parameters<typeof setProjectMemberAccessActionImpl>) {
  return setProjectMemberAccessActionImpl(...args);
}

export async function removeProjectMemberAction(...args: Parameters<typeof removeProjectMemberActionImpl>) {
  return removeProjectMemberActionImpl(...args);
}

export async function createColumnAction(...args: Parameters<typeof createColumnActionImpl>) {
  return createColumnActionImpl(...args);
}

export async function updateColumnAction(...args: Parameters<typeof updateColumnActionImpl>) {
  return updateColumnActionImpl(...args);
}

export async function moveColumnAction(...args: Parameters<typeof moveColumnActionImpl>) {
  return moveColumnActionImpl(...args);
}

export async function deleteColumnAction(...args: Parameters<typeof deleteColumnActionImpl>) {
  return deleteColumnActionImpl(...args);
}

export async function restoreColumnAction(...args: Parameters<typeof restoreColumnActionImpl>) {
  return restoreColumnActionImpl(...args);
}

export async function updateBoardAction(...args: Parameters<typeof updateBoardActionImpl>) {
  return updateBoardActionImpl(...args);
}

export async function deleteBoardAction(...args: Parameters<typeof deleteBoardActionImpl>) {
  return deleteBoardActionImpl(...args);
}

export async function restoreTaskAction(...args: Parameters<typeof restoreTaskActionImpl>) {
  return restoreTaskActionImpl(...args);
}

export async function createTaskAction(...args: Parameters<typeof createTaskActionImpl>) {
  return createTaskActionImpl(...args);
}

export async function updateTaskAction(...args: Parameters<typeof updateTaskActionImpl>) {
  return updateTaskActionImpl(...args);
}

export async function moveTaskAction(...args: Parameters<typeof moveTaskActionImpl>) {
  return moveTaskActionImpl(...args);
}

export async function deleteTaskAction(...args: Parameters<typeof deleteTaskActionImpl>) {
  return deleteTaskActionImpl(...args);
}

export async function addCommentAction(...args: Parameters<typeof addCommentActionImpl>) {
  return addCommentActionImpl(...args);
}

export async function addSubtaskAction(...args: Parameters<typeof addSubtaskActionImpl>) {
  return addSubtaskActionImpl(...args);
}

export async function toggleSubtaskAction(...args: Parameters<typeof toggleSubtaskActionImpl>) {
  return toggleSubtaskActionImpl(...args);
}

/** Writes a fresh summary of a project (the summary agent). Any person who can see the project may ask. */
export async function generateProjectSummaryAction(...args: Parameters<typeof generateProjectSummaryActionImpl>) {
  return generateProjectSummaryActionImpl(...args);
}

/** The project's stored summaries, newest first. */
export async function loadProjectSummaries(...args: Parameters<typeof loadProjectSummariesImpl>) {
  return loadProjectSummariesImpl(...args);
}
