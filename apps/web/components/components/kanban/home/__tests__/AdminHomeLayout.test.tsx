// @vitest-environment jsdom
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AdminHome } from '@buxa/shared/home/homeData';
import { Dashboard } from '@/components/views/kanban/Dashboard';

Object.assign(globalThis, { React });

const TODAY = '2027-01-10';

const admin = {
  kind: 'admin',
  firstName: 'Sam',
  camp: { name: 'Summer Camp', today: TODAY, timeZone: 'UTC' },
  attention: {
    total: 1,
    items: [
      {
        id: 'staffing:g1',
        kind: 'staffing',
        title: 'Seniors needs 2 more staff',
        subtitle: 'Summer · 0 assigned',
        action: 'Add staff',
        href: '/camp/sessions/s1/groups',
      },
    ],
  },
  today: { onSite: 12, checkedInToday: 20 },
  classesRunning: 2,
  staffOnSite: { onSite: 3, total: 4 },
  sessionHealth: null,
  upcomingClasses: [],
  checkInsByDay: null,
  tasks: {
    open: 1,
    overdue: 0,
    dueSoon: 0,
    toDo: 1,
    inProgress: 0,
    rows: [
      {
        id: 't1',
        boardId: 'b1',
        boardName: 'Registration',
        title: 'Publish the date',
        restricted: false,
        due: null,
        assigneeId: null,
        overdue: false,
        dueSoon: false,
      },
    ],
  },
} as unknown as AdminHome;

function mount(data: AdminHome) {
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(<Dashboard data={data} />);
  document.body.replaceChildren(container);

  return container;
}

describe('admin home layout', () => {
  it('shows today at camp as one row of stat cards, one card per figure', () => {
    const root = mount(admin);
    const row = root.querySelector('.stats-home');
    expect(row).not.toBeNull();
    expect(row?.querySelectorAll('.stat')).toHaveLength(4);
    expect(row?.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('3 of 4 staff on site');
  });

  it('sits needs attention and tasks in the same two-column row', () => {
    const root = mount(admin);
    const attention = root.querySelector('#needs-attention-title')?.closest('section');
    const tasks = root.querySelector('#tasks-title')?.closest('section');
    expect(attention?.parentElement).toBe(tasks?.parentElement);
    expect(attention?.parentElement?.classList.contains('home-row-even')).toBe(true);
  });

  it('draws each task row as a separate card', () => {
    const root = mount(admin);
    const rows = root.querySelector('#tasks-title')?.closest('section')?.querySelectorAll(':scope > ul > li');
    expect(rows?.length).toBe(1);
    expect(rows?.[0].classList.contains('buxa:border')).toBe(true);
    expect(root.querySelector('ul.home-task-list')).toBeNull();
  });
});
