/*
 * Drawings of parts of the app, with made-up people. They are not screenshots and hold no real controls:
 * each is one image to a screen reader, described by its label.
 */
import type { ReactNode } from 'react';

import type { Landing } from '@/payload-types';

export type Visual = NonNullable<NonNullable<Landing['features']>[number]['visual']>;

function Screen({
  label,
  title,
  meta,
  children,
}: {
  label: string;
  title: string;
  meta?: string;
  children: ReactNode;
}) {
  return (
    <div className="mock" role="img" aria-label={label}>
      <div className="mock-bar">
        <strong>{title}</strong>
        {meta ? <span>{meta}</span> : null}
      </div>
      <div className="mock-body">{children}</div>
    </div>
  );
}

function Pill({ tone, children }: { tone: 'ok' | 'warn' | 'crit' | 'agent'; children: ReactNode }) {
  return <span className={`mock-pill mock-pill-${tone}`}>{children}</span>;
}

function Row({ main, sub, end }: { main: string; sub?: string; end?: ReactNode }) {
  return (
    <div className="mock-row">
      <span>
        <b>{main}</b>
        {sub ? <small>{sub}</small> : null}
      </span>
      {end}
    </div>
  );
}

export function PickupMock() {
  return (
    <Screen
      label="Pick-up screen: a child is being checked out. One guardian is allowed to pick up and is chosen; another is not allowed and cannot be chosen."
      title="Check out"
      meta="Camp Birchwood"
    >
      <Row main="Nia Okafor" sub="Otters · in since 08:52" end={<Pill tone="ok">On site</Pill>} />
      <p className="mock-label">Who is collecting?</p>
      <div className="mock-choice mock-choice-on">
        <span className="mock-radio" />
        <Row main="Adaeze Okafor" sub="Guardian" end={<Pill tone="ok">Can pick up</Pill>} />
      </div>
      <div className="mock-choice">
        <span className="mock-radio" />
        <Row main="Tobi Okafor" sub="Guardian" end={<Pill tone="crit">Not allowed</Pill>} />
      </div>
      <span className="mock-action">Check out to Adaeze</span>
    </Screen>
  );
}

/** A pattern that reads as a QR code. It encodes nothing. */
function BadgeCode() {
  const size = 21;
  const finders = [
    [0, 0],
    [size - 7, 0],
    [0, size - 7],
  ];
  const inFinder = (x: number, y: number) =>
    finders.some(([fx, fy]) => x >= fx - 1 && x <= fx + 7 && y >= fy - 1 && y <= fy + 7);
  let path = '';
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!inFinder(x, y) && (x * 7 + y * 11 + x * y * 3) % 5 < 2) {
        path += `M${x} ${y}h1v1h-1z`;
      }
    }
  }
  for (const [x, y] of finders) {
    path += `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`;
  }

  return (
    <svg className="mock-code" viewBox="-2 -2 25 25">
      <rect x="-2" y="-2" width="25" height="25" fill="#ffffff" />
      {/* A QR code stays dark on white in both themes, so a camera can read it. */}
      <path d={path} fill="#272932" fillRule="evenodd" />
    </svg>
  );
}

function CheckinMock() {
  return (
    <Screen
      label="Check-in: a camper’s QR badge has been scanned. The camper is checked in and their membership is valid."
      title="Check in"
      meta="24 on site"
    >
      <div className="mock-scan">
        <BadgeCode />
        <div>
          <b>Theo Marsh</b>
          <small>Herons · badge scanned 08:47</small>
          <span className="mock-pills">
            <Pill tone="ok">Checked in</Pill>
            <Pill tone="ok">Membership valid</Pill>
          </span>
        </div>
      </div>
      <Row main="Ines Duarte" sub="Foxes · 08:44" end={<Pill tone="ok">On site</Pill>} />
      <Row main="Sami Haddad" sub="Otters · 08:41" end={<Pill tone="ok">On site</Pill>} />
    </Screen>
  );
}

function GroupsMock() {
  const groups = [
    { name: 'Otters', filled: 14, capacity: 16, staff: 2, tone: 'ok', note: 'Within 1:8' },
    { name: 'Foxes', filled: 8, capacity: 8, staff: 1, tone: 'warn', note: 'Full' },
    { name: 'Herons', filled: 9, capacity: 16, staff: 1, tone: 'crit', note: 'Over 1:8' },
  ] as const;

  return (
    <Screen
      label="Groups for a session: one group within its staff ratio, one full, and one over its ratio and flagged."
      title="Groups"
      meta="Week 2"
    >
      {groups.map(group => (
        <div key={group.name}>
          <Row
            main={group.name}
            sub={`${group.filled} of ${group.capacity} campers · ${group.staff} staff`}
            end={<Pill tone={group.tone}>{group.note}</Pill>}
          />
          <div className="mock-meter">
            <span
              style={{ width: `${(group.filled / group.capacity) * 100}%`, background: `var(--f-${group.tone})` }}
            />
          </div>
        </div>
      ))}
    </Screen>
  );
}

function TasksMock() {
  const columns = [
    { name: 'To do', cards: ['Order life jackets', 'Print week 3 badges'] },
    { name: 'Doing', cards: ['Check canoes', 'Plan rain-day rooms'] },
  ];
  const days = [
    { day: 'Mon', due: 1 },
    { day: 'Tue', due: 0 },
    { day: 'Wed', due: 2 },
    { day: 'Thu', due: 1 },
    { day: 'Fri', due: 0 },
  ];

  return (
    <Screen
      label="A task board with to-do and doing columns, above a week calendar marking when tasks are due."
      title="Opening week"
      meta="Board"
    >
      <div className="mock-columns">
        {columns.map(column => (
          <div key={column.name} className="mock-column">
            <p className="mock-label">{column.name}</p>
            {column.cards.map(card => (
              <span key={card} className="mock-card">
                {card}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="mock-week">
        {days.map(({ day, due }) => (
          <span key={day}>
            {day}
            <i>{'● '.repeat(due)}</i>
          </span>
        ))}
      </div>
    </Screen>
  );
}

function AssistantMock() {
  return (
    <Screen
      label="Ask Buxa: a staff member asks for a task. The assistant drafts it and waits for the person to apply or dismiss it."
      title="Ask Buxa"
    >
      <p className="mock-bubble">Add a task to check the canoes on Thursday.</p>
      <div className="mock-proposal">
        <Pill tone="agent">Proposed, not saved</Pill>
        <Row main="New task: Check canoes" sub="Board: Opening week · Due Thursday" />
        <span className="mock-buttons">
          <span className="mock-action">Apply</span>
          <span className="mock-action mock-action-quiet">Dismiss</span>
        </span>
      </div>
    </Screen>
  );
}

function ParentMock() {
  return (
    <Screen
      label="Parent portal: one child’s day, with check-in time, classes and badge."
      title="Nia’s day"
      meta="Parent"
    >
      <Row main="Checked in" sub="08:52" end={<Pill tone="ok">On site</Pill>} />
      <Row main="Swimming" sub="09:30 – 10:30 · Pool" />
      <Row main="Canoeing" sub="11:00 – 12:00 · Lake" />
      <Row main="Pick-up badge" sub="Show it at the gate" end={<BadgeCode />} />
    </Screen>
  );
}

export const mockups: Record<Visual, () => ReactNode> = {
  checkin: CheckinMock,
  groups: GroupsMock,
  tasks: TasksMock,
  assistant: AssistantMock,
  parent: ParentMock,
};
