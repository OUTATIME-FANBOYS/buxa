import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ParentChild, ParentClass, ParentWeekDay } from '@buxa/shared/home/homeData';
import { ParentHome, classTimeRange, greetingFor } from '@/components/components/parent';

const LA = 'America/Los_Angeles';

function klass(over: Partial<ParentClass> & Pick<ParentClass, 'id' | 'childId' | 'childName'>): ParentClass {
  return {
    className: 'Clay',
    sessionName: 'Art Session',
    startsAt: '2027-01-11T17:00:00.000Z', // 09:00 Mon 11 Jan, camp time (PST)
    endsAt: '2027-01-11T18:30:00.000Z',
    location: 'Studio 1',
    timeZone: LA,
    ...over,
  };
}

const ava: ParentChild = {
  id: 'k1',
  givenName: 'Ava',
  familyName: 'Ng',
  age: 11,
  campId: 'o1',
  campName: 'Lake Camp',
  timeZone: LA,
  checkedInAt: '2027-01-11T18:12:00.000Z', // 10:12 PST
  nextClass: klass({ id: 'c1', childId: 'k1', childName: 'Ava' }),
};
const ben: ParentChild = {
  ...ava,
  id: 'k2',
  givenName: 'Ben',
  familyName: 'Ng',
  age: 8,
  checkedInAt: null,
  nextClass: klass({ id: 'c2', childId: 'k2', childName: 'Ben', className: 'Swim', location: 'Lake' }),
};
const week: ParentWeekDay[] = [
  { day: '2027-01-11', classes: [klass({ id: 'c1', childId: 'k1', childName: 'Ava' })] },
  {
    day: '2027-01-12',
    classes: [klass({ id: 'c2', childId: 'k2', childName: 'Ben', className: 'Swim', location: 'Lake' })],
  },
];

const render = (over: Partial<Parameters<typeof ParentHome>[0]> = {}) =>
  renderToStaticMarkup(
    <ParentHome
      firstName="Alex"
      greeting="Good morning"
      kids={[ava, ben]}
      week={week}
      clock="24h"
      badge={null}
      {...over}
    />,
  );

describe('ParentHome', () => {
  it('renders one card per child, and only the parent children', () => {
    const html = render();
    expect(html.match(/class="panel parent-child"/g)).toHaveLength(2);
    expect(html).toContain('Ava Ng');
    expect(html).toContain('Ben Ng');
  });

  it('shows the greeting and the status tags: checked in with the time, or not arrived yet', () => {
    const html = render();
    expect(html).toContain('Good morning, Alex');
    expect(html).toContain('Your children this week');
    expect(html).toContain('Checked in 10:12');
    expect(html).toContain('Not arrived yet');
  });

  it('has no tasks card and no to-do card, and no messages card, in the DOM', () => {
    const html = render();
    expect(html).not.toMatch(/tasks/i);
    expect(html).not.toMatch(/to do|to-do|things to do/i);
    expect(html).not.toMatch(/parent-todo|Messages/);
  });

  it('shows the this-week schedule grouped by day, with a child tag on each row', () => {
    const html = render();
    expect(html).toContain('This week');
    expect(html.match(/class="parent-day"/g)).toHaveLength(2);
    expect(html).toContain('Ava');
    expect(html).toContain('Ben');
  });

  it('says so when nothing is scheduled this week, instead of an empty list', () => {
    expect(render({ week: [] })).toContain('No classes this week.');
  });

  it('removes the check-in badge card when no badge can be shown', () => {
    expect(render({ badge: null })).not.toContain('Check-in badge');
  });

  it('shows the check-in badge card with "Show full screen" when a badge is given', () => {
    const html = render({
      badge: {
        childId: 'k1',
        campId: 'o1',
        childName: 'Ava Ng',
        campName: 'Lake Camp',
        payload: 'bx1.AAAAAAAAAAAAAAAAAAAAAA',
      },
    });
    expect(html).toContain('Check-in badge');
    expect(html).toContain('Show full screen');
  });
});

describe('camp time in another browser zone', () => {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env.TZ;
    // A viewer in Kolkata (+5:30): the class must still read 09:00–10:30 in the camp's zone.
    process.env.TZ = 'Asia/Kolkata';
  });
  afterEach(() => {
    process.env.TZ = saved;
  });

  it('formats a class in the camp zone, not the browser zone', () => {
    expect(classTimeRange(klass({ id: 'x', childId: 'k1', childName: 'Ava' }), '24h')).toBe('09:00–10:30');
    expect(classTimeRange(klass({ id: 'x', childId: 'k1', childName: 'Ava' }), '12h')).toBe('9:00 AM–10:30 AM');
  });

  it('renders the schedule row at the camp time for that viewer', () => {
    const html = render();
    expect(html).toContain('09:00–10:30');
    expect(html).not.toContain('22:30');
  });
});

describe('greetingFor', () => {
  it.each([
    [0, 'Good morning'],
    [11, 'Good morning'],
    [12, 'Good afternoon'],
    [17, 'Good afternoon'],
    [18, 'Good evening'],
  ])('hour %i is %s', (hour, expected) => {
    expect(greetingFor(hour)).toBe(expected);
  });
});
