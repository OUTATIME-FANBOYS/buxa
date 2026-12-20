import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AdminTasks, HomeTask, NeedsAttention, SessionHealth, TodayAtCamp } from '@buxa/shared/home/homeData';
import { NeedsAttentionCard } from '../NeedsAttentionCard';
import { SessionHealthCard } from '../SessionHealthCard';
import { TasksCard } from '../TasksCard';
import { TodayCard } from '../TodayCard';
import { UpcomingClassesCard } from '../UpcomingClassesCard';
import { campDayLabel, daysBetween } from '../campDate';

Object.assign(globalThis, { React });

const TODAY = '2027-01-10';

const attention: NeedsAttention = {
  total: 2,
  items: [
    {
      id: 'staffing:g1',
      kind: 'staffing',
      title: 'Seniors needs 2 more staff at full capacity',
      subtitle: 'Summer · 0 assigned',
      action: 'Add staff',
      href: '/camp/sessions/s1/groups',
    },
    {
      id: 'task:t1',
      kind: 'task',
      title: 'Publish the date',
      subtitle: 'Registration · Overdue 1 day',
      action: 'Open task',
      href: '/camp/boards/b1',
    },
  ],
};

const task = (id: string, extra: Partial<HomeTask>): HomeTask => ({
  id,
  boardId: 'b1',
  boardName: 'Registration',
  title: `Task ${id}`,
  restricted: false,
  due: null,
  assigneeId: null,
  overdue: false,
  dueSoon: false,
  ...extra,
});

describe('NeedsAttentionCard', () => {
  it('renders nothing when there is nothing to do, so the card is removed', () => {
    expect(renderToStaticMarkup(<NeedsAttentionCard attention={null} />)).toBe('');
    expect(renderToStaticMarkup(<NeedsAttentionCard attention={{ total: 0, items: [] }} />)).toBe('');
  });

  it('each row links to the page that fixes it', () => {
    const html = renderToStaticMarkup(<NeedsAttentionCard attention={attention} />);
    expect(html).toContain('href="/camp/sessions/s1/groups"');
    expect(html).toContain('Add staff');
    expect(html).toContain('href="/camp/boards/b1"');
    expect(html).toContain('2 items');
  });

  it('draws each tag as liquid glass, and gives placement and task different tones', () => {
    const placementAndTask: NeedsAttention = {
      total: 2,
      items: [
        { ...attention.items[0], id: 'placement:p1', kind: 'placement', title: 'Ana waits for a place' },
        { ...attention.items[1], id: 'task:t2', kind: 'task' },
      ],
    };
    const html = renderToStaticMarkup(<NeedsAttentionCard attention={placementAndTask} />);
    const placement = html.match(/<span class="([^"]*)"[^>]*>(?:(?!<\/span>).)*Placement/s)?.[1] ?? '';
    const task = html.match(/<span class="([^"]*)"[^>]*>(?:(?!<\/span>).)*Task<\/span>/s)?.[1] ?? '';
    expect(placement).toContain('tone-info');
    expect(task).toContain('tone-warn');
    expect(placement).not.toBe(task);
    expect(placement).toContain('backdrop-blur');
    expect(task).toContain('backdrop-blur');
  });

  it('says See all with the full total when the card is capped', () => {
    const html = renderToStaticMarkup(<NeedsAttentionCard attention={{ ...attention, total: 7 }} />);
    expect(html).toContain('See all 7 items');
  });
});

describe('TodayCard', () => {
  it('renders nothing when no figure may be read', () => {
    expect(renderToStaticMarkup(<TodayCard day={TODAY} today={null} classesRunning={null} staff={null} />)).toBe('');
  });

  it('shows the camp figures in the camp day, with the staff ring', () => {
    const today: TodayAtCamp = { onSite: 12, checkedInToday: 20 };
    const html = renderToStaticMarkup(
      <TodayCard day={TODAY} today={today} classesRunning={4} staff={{ onSite: 9, total: 11 }} />,
    );
    expect(html).toContain('Sun 10 Jan');
    expect(html).toContain('9 of 11 staff on site');
    expect(html).toContain('4');
    expect(html).toContain('classes running now');
  });
});

describe('SessionHealthCard', () => {
  it('renders nothing without a live session', () => {
    expect(renderToStaticMarkup(<SessionHealthCard health={[]} />)).toBe('');
  });

  it('shows one panel for each live session', () => {
    const one: SessionHealth = {
      sessionId: 's1',
      name: 'Art Session',
      href: '/camp/sessions/s1',
      places: 8,
      filled: 2,
      waitlisted: 0,
      unplaced: 1,
    };
    const two: SessionHealth = { ...one, sessionId: 's2', name: 'Summer Session', href: '/camp/sessions/s2' };
    const html = renderToStaticMarkup(<SessionHealthCard health={[one, two]} />);
    expect(html).toContain('Art Session');
    expect(html).toContain('Summer Session');
    expect(html.match(/<section/g)?.length).toBe(2);
  });

  it('shows places filled, the waitlist and the link to the session', () => {
    const health: SessionHealth = {
      sessionId: 's1',
      name: 'Summer',
      href: '/camp/sessions/s1',
      places: 50,
      filled: 38,
      waitlisted: 5,
      unplaced: 3,
    };
    const html = renderToStaticMarkup(<SessionHealthCard health={[health]} />);
    expect(html).toContain('38 of 50 places filled');
    expect(html).toContain('5 waitlisted');
    expect(html).toContain('3 unplaced');
    expect(html).toContain('href="/camp/sessions/s1"');
  });
});

describe('TasksCard', () => {
  const tasks: AdminTasks = {
    open: 3,
    overdue: 1,
    dueSoon: 1,
    toDo: 2,
    inProgress: 1,
    rows: [
      task('late', { due: '2027-01-09', overdue: true }),
      task('soon', { due: '2027-01-13', dueSoon: true, assigneeId: 'u-9' }),
      task('kid', { restricted: true, title: null, due: '2027-02-20' }),
    ],
  };

  it('renders nothing when there are no open tasks', () => {
    expect(renderToStaticMarkup(<TasksCard tasks={null} today={TODAY} />)).toBe('');
    expect(renderToStaticMarkup(<TasksCard tasks={{ ...tasks, open: 0, rows: [] }} today={TODAY} />)).toBe('');
  });

  it('the status counts and the footer total come from the same open set the link opens', () => {
    const html = renderToStaticMarkup(<TasksCard tasks={tasks} today={TODAY} />);
    expect(html).toContain('To do · 2');
    expect(html).toContain('In progress · 1');
    expect(html).toContain('See all 3 tasks');
    expect(html).toContain('href="/camp/boards"');
  });

  it('each task is its own bordered row card, in a list with a gap and no dividers', () => {
    const html = renderToStaticMarkup(<TasksCard tasks={tasks} today={TODAY} />);
    expect(
      html.match(/<li class="[^"]*buxa:rounded-\[var\(--r-2\)\][^"]*buxa:border-\[var\(--line\)\][^"]*">/g),
    ).toHaveLength(3);
    expect(html).toMatch(/<ul class="[^"]*buxa:gap-2[^"]*">/);
    expect(html).not.toContain('home-task-list');
  });

  it('due tags are in words with the day count, and a restricted task shows no title', () => {
    const html = renderToStaticMarkup(<TasksCard tasks={tasks} today={TODAY} />);
    expect(html).toContain('Overdue 1 day');
    expect(html).toContain('Due in 3 days');
    expect(html).toContain('Task hidden');
    expect(html).toContain('Restricted');
    expect(html).not.toContain('Task kid');
  });
});

describe('UpcomingClassesCard', () => {
  it('renders nothing when the viewer may not read classes', () => {
    expect(renderToStaticMarkup(<UpcomingClassesCard rows={null} />)).toBe('');
  });

  it('says so when none are scheduled', () => {
    expect(renderToStaticMarkup(<UpcomingClassesCard rows={[]} />)).toContain('No upcoming classes are scheduled.');
  });

  it('lists the day and time as given (already in camp time)', () => {
    const html = renderToStaticMarkup(
      <UpcomingClassesCard
        rows={[{ id: 'c1', className: 'Acrylics', day: 'Tue 5 Jan', time: '10:25–16:25', location: 'Studio 1' }]}
      />,
    );
    expect(html).toContain('Tue 5 Jan · 10:25–16:25');
  });
});

describe('camp day helpers', () => {
  it('formats a camp day as "Mon 4 Jan", whatever the browser zone', () => {
    expect(campDayLabel('2027-01-04')).toBe('Mon 4 Jan');
  });

  it('counts whole camp days either side of today', () => {
    expect(daysBetween('2027-01-09', '2027-01-10')).toBe(1);
    expect(daysBetween('2027-01-10', '2027-01-13')).toBe(3);
  });
});

describe('admin home rows', () => {
  it('lays each attention item out as a row with its action button on the right', () => {
    const html = renderToStaticMarkup(<NeedsAttentionCard attention={attention} />);
    expect(html.match(/<li class="[^"]*buxa:grid-cols-\[auto_minmax\(0,1fr\)_auto\][^"]*">/g)).toHaveLength(2);
    expect(html).toMatch(/<li class="[^"]*">.*?Add staff<\/a><\/li>/s);
    expect(html).toContain('Seniors needs 2 more staff at full capacity');
  });

  it('draws the task status as a stacked bar sized to the counts', () => {
    const tasks: AdminTasks = { open: 4, overdue: 0, dueSoon: 0, rows: [], toDo: 3, inProgress: 1 };
    const html = renderToStaticMarkup(<TasksCard tasks={tasks} today={TODAY} />);
    expect(html).toContain('width:75%');
    expect(html).toContain('width:25%');
  });

  it('leaves the bar out when no task is open in either status', () => {
    const tasks: AdminTasks = { open: 0, overdue: 0, dueSoon: 0, rows: [], toDo: 0, inProgress: 0 };
    expect(renderToStaticMarkup(<TasksCard tasks={tasks} today={TODAY} />)).toBe('');
  });
});
