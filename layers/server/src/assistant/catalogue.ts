import { can, isInstructorView, type Action, type Actor } from '@buxa/domain';
import type { ToolName } from './tools';

/**
 * Who may use each tool, in one place. The list the model sees is filtered by this, and the service checks it again when a tool is
 * run, proposed or applied. The service behind each tool checks its own permission as well. Parents have no assistant in this
 * release, so there is no rule for them.
 */

import { isOn, type Area, type Operation, type Switches } from './switches';

/** The services the newer tools need. */
export interface Wired {
  groups: boolean;
  people: boolean;
  attendance: boolean;
}

interface Rule {
  area: Area;
  op: Operation;
  /** The argument that names an existing record: with it the call changes that record, without it the call creates one. */
  edits?: string;
  needs: Action;
  /** Not for an instructor's restricted view, who reads only their own classes, week and boards. */
  office?: true;
  /** Proposing and applying changes is for admins and the owner. */
  admin?: true;
  wired?: keyof Wired;
}

const read = (area: Area, needs: Action, more: Partial<Rule> = {}): Rule => ({ area, op: 'read', needs, ...more });
const change = (area: Area, needs: Action, more: Partial<Rule> = {}): Rule => ({
  area,
  op: 'change',
  needs,
  office: true,
  admin: true,
  ...more,
});

export const RULES: Record<ToolName, Rule> = {
  'sessions.list': read('sessions', 'events:read'),
  'classes.list': read('sessions', 'events:read'),
  'instructors.list': read('sessions', 'classes:manage', { office: true }),
  'staffing.gaps': read('sessions', 'classes:manage', { office: true }),
  'rooms.list': read('groups', 'events:read', { office: true }),
  'groups.list': read('groups', 'people:read', { office: true, wired: 'groups' }),
  'placement.summary': read('placement', 'classes:manage', { office: true, wired: 'groups' }),
  'attendance.now': read('attendance', 'attendance:read', { office: true, wired: 'attendance' }),
  'tasks.list': read('projects', 'tasks:read'),
  'tasks.get': read('projects', 'tasks:read'),
  'tasks.due': read('projects', 'tasks:read'),
  'people.staff': read('people', 'people:read', { office: true, wired: 'people' }),
  'reports.capacity': read('reports', 'classes:manage', { office: true }),
  'task.move': change('projects', 'tasks:move', { admin: undefined, office: undefined }),
  'task.update': change('projects', 'tasks:update', { admin: undefined, office: undefined }),
  'class.create': change('sessions', 'classes:manage', { op: 'create', admin: undefined }),
  'session.create': change('sessions', 'classes:manage', { op: 'create', admin: undefined }),
  'session.archive': change('sessions', 'classes:manage', { admin: undefined }),
  'session.delete': change('sessions', 'classes:manage', { admin: undefined }),
  'teacher.assign': change('sessions', 'classes:manage', { admin: undefined }),
  'project.delete': change('projects', 'tasks:manage_board', { admin: undefined }),
  'tasks.create': change('projects', 'tasks:create', { op: 'create' }),
  'tasks.change': change('projects', 'tasks:update'),
  'classes.edit': change('sessions', 'classes:manage'),
  'sessions.edit': change('sessions', 'classes:manage'),
  'groups.save': change('groups', 'classes:manage', { wired: 'groups', op: 'create', edits: 'group' }),
  'rooms.save': change('groups', 'classes:manage', { wired: 'groups', op: 'create', edits: 'room' }),
  'placement.auto': change('placement', 'classes:manage', { op: 'create', wired: 'groups' }),
  'placement.enrol': change('placement', 'classes:manage', { op: 'create', wired: 'people' }),
};

/** The camp's switches for one call. A tool that can create or change is offered if either is on; its arguments decide which. */
export function switchedOn(tool: ToolName, switches: Switches, args?: Record<string, unknown>): boolean {
  const { area, op, edits } = RULES[tool];
  if (!edits) {
    return isOn(switches, area, op);
  }
  if (!args) {
    return isOn(switches, area, 'create') || isOn(switches, area, 'change');
  }

  return isOn(switches, area, args[edits] === undefined ? 'create' : 'change');
}

export function toolAllowed(
  tool: ToolName,
  actor: Actor,
  wired?: Wired,
  switches: Switches = {},
  args?: Record<string, unknown>,
): boolean {
  const rule = RULES[tool];
  if (!switchedOn(tool, switches, args)) {
    return false;
  }
  if (rule.office && isInstructorView(actor)) {
    return false;
  }
  if (rule.admin && actor.role !== 'owner' && actor.role !== 'admin') {
    return false;
  }
  if (rule.wired && wired && !wired[rule.wired]) {
    return false;
  }

  return can(actor, rule.needs, { assignedToClass: true });
}
