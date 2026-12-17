import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { HomeClass, HomeTask, TaskSummary, TeacherHome as TeacherHomeData } from '@buxa/shared/home/homeData';
import { TeacherHome } from '../TeacherHome';

Object.assign(globalThis, { React });

/** 4 Jan 2027 is a Monday. The class is at 10:25 in Los Angeles, and "now" is 09:15 there: starts in 1 h 10 min. */
const NOW = new Date('2027-01-04T17:15:00.000Z');
const CLASS_TODAY: HomeClass = {
  id: 'cls-today',
  className: 'Acrylics',
  startsAt: '2027-01-04T18:25:00.000Z',
  location: 'Studio 1',
};
const NEXT_WEDNESDAY: HomeClass = {
  id: 'cls-wed',
  className: 'Acrylics',
  startsAt: '2027-01-06T18:25:00.000Z',
  location: 'Studio 1',
};

const task = (over: Partial<HomeTask>): HomeTask => ({
  id: 't1',
  boardId: 'b1',
  boardName: 'Craft',
  title: 'Order acrylic paint for week 2',
  restricted: false,
  due: '2027-01-08',
  assigneeId: 'u1',
  overdue: false,
  dueSoon: true,
  ...over,
});

const summary = (rows: HomeTask[]): TaskSummary => ({
  open: rows.length,
  overdue: rows.filter(r => r.overdue).length,
  dueSoon: rows.filter(r => r.dueSoon).length,
  rows,
});

/** A full teacher home (board on, check-in on); each test turns cards off. */
function teacher(over: Partial<TeacherHomeData> = {}): TeacherHomeData {
  return {
    kind: 'teacher',
    firstName: 'Tanmay',
    camp: { campId: 'o1', name: 'Camp Lake', timeZone: 'America/Los_Angeles', today: '2027-01-04' },
    todayClasses: [CLASS_TODAY],
    nextClass: NEXT_WEDNESDAY,
    thisWeek: [CLASS_TODAY, NEXT_WEDNESDAY],
    todayRoster: { classId: 'cls-today', campers: 6, ageMin: 4, ageMax: 8 },
    alerts: [{ camperId: 'k1', name: 'Eli Gupta', label: 'Peanut allergy' }],
    canCheckIn: true,
    tasks: summary([task({})]),
    ...over,
  };
}

const render = (home: TeacherHomeData) => renderToStaticMarkup(<TeacherHome home={home} now={NOW} />);

/** The cards on the screen, by their heading. A card with nothing to say is not in the markup at all. */
function cardTitles(html: string): string[] {
  return ['Campers with alerts', 'This week', 'My tasks'].filter(title => html.includes(title));
}

describe('teacher home: the four variants (board access x check-in)', () => {
  it('board on, check-in on: today with Take attendance, alerts, this week and My tasks', () => {
    const html = render(teacher());
    expect(html).toContain('Take attendance');
    expect(html).toContain('Roster');
    expect(cardTitles(html)).toEqual(['Campers with alerts', 'This week', 'My tasks']);
  });

  it('board on, check-in off: no Take attendance button, and My tasks stays', () => {
    const html = render(teacher({ canCheckIn: false }));
    expect(html).not.toContain('Take attendance');
    expect(html).toContain('Roster');
    expect(cardTitles(html)).toEqual(['Campers with alerts', 'This week', 'My tasks']);
  });

  it('board off, check-in on: no My tasks card and no "Only tasks" note, and the check-in button stays', () => {
    const html = render(teacher({ tasks: null }));
    expect(html).toContain('Take attendance');
    expect(html).not.toContain('My tasks');
    expect(html).not.toContain('Only tasks assigned to you');
    expect(cardTitles(html)).toEqual(['Campers with alerts', 'This week']);
  });

  it('board off, check-in off: only the alerts and this week, and no Take attendance', () => {
    const html = render(teacher({ tasks: null, canCheckIn: false }));
    expect(html).not.toContain('Take attendance');
    expect(html).not.toContain('My tasks');
    expect(cardTitles(html)).toEqual(['Campers with alerts', 'This week']);
  });
});

describe('teacher home: no empty gap and no empty cards', () => {
  it('a card whose data is null or empty is removed, not shown', () => {
    const html = render(teacher({ alerts: null, thisWeek: [], tasks: null }));
    expect(cardTitles(html)).toEqual([]);
    expect(html).toContain('Take attendance');
  });

  it('an empty alerts list removes the alerts card', () => {
    expect(cardTitles(render(teacher({ alerts: [] })))).toEqual(['This week', 'My tasks']);
  });

  it('a board with no open tasks removes My tasks (no empty card)', () => {
    expect(cardTitles(render(teacher({ tasks: summary([]) })))).toEqual(['Campers with alerts', 'This week']);
  });

  it('without a roster, Roster is not offered (the link would not open)', () => {
    const html = render(teacher({ todayRoster: null }));
    expect(html).not.toContain('>Roster<');
    expect(html).toContain('Take attendance');
  });
});

describe('teacher home: today', () => {
  it('shows the class, time in camp time, room, campers, ages and the starts-in tag', () => {
    const html = render(teacher());
    expect(html).toContain('Acrylics');
    expect(html).toContain('10:25 · Studio 1 · 6 campers · Ages 4–8');
    expect(html).toContain('Starts in 1 h 10 min');
    expect(html).toContain('Good morning, Tanmay');
  });

  it('no class today: the line reads "No class today. Next: Wed 6 Jan", not an empty card', () => {
    const html = render(teacher({ todayClasses: [], todayRoster: null, alerts: [] }));
    expect(html).toContain('No class today. Next: Wed 6 Jan');
    expect(html).not.toContain('Take attendance');
    expect(html).not.toContain('Starts in');
  });

  it('no class today and no next class: a plain "No class today."', () => {
    const html = render(teacher({ todayClasses: [], nextClass: null, todayRoster: null }));
    expect(html).toContain('No class today.');
    expect(html).not.toContain('Next:');
  });

  it('shows no camp-wide numbers', () => {
    const html = render(teacher());
    expect(html).not.toMatch(/Checked in|On site|Valid memberships|membership/i);
  });
});

describe('teacher home: tasks', () => {
  it('a restricted task shows "Task hidden" and never its title', () => {
    const html = render(
      teacher({
        tasks: summary([task({ id: 't2', title: null, restricted: true, dueSoon: false, due: null })]),
      }),
    );
    expect(html).toContain('Task hidden');
    expect(html).toContain('Restricted');
    expect(html).toContain('Mentions a child. Needs child details access.');
    expect(html).not.toContain('Order acrylic paint');
  });

  it('the note under My tasks says what is shown', () => {
    expect(render(teacher())).toContain('Only tasks assigned to you, from boards you belong to.');
  });
});

describe('teacher home: this week', () => {
  it('lists the meetings and links to My classes', () => {
    const html = render(teacher());
    expect(html).toContain('All meetings');
    expect(html).toContain('/camp/my-classes');
    expect(html).toContain('Wed 6 Jan');
  });
});
