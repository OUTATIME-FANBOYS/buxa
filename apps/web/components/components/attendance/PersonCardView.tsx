import type { ReactNode } from 'react';
import { CAMP_ROLE_LABELS, type CampRole } from '@buxa/domain';
import { Avatar, Pill } from '@/components/elements';
import type { RoleTone } from '@buxa/shared';
import type { PersonCard } from '@buxa/shared';
import { attendanceDisplayName } from '@buxa/shared';
import { formatCampTime } from '@buxa/shared';
import { StatusPill } from './StatusPill';
import type { ClockFormat } from '@buxa/domain';

const ROLE_TONE: Partial<Record<CampRole, RoleTone>> = { camper: 'role-camper', guardian: 'role-guardian' };

interface Props {
  card: PersonCard;
  timeZone: string;
  clockFormat: ClockFormat;
  children: ReactNode;
}

/** The person as the desk needs them: a big name, what they are, their status in words, and since when they are on site. */
export function PersonCardView({ card, timeZone, clockFormat, children }: Props) {
  const { person, onSiteSince } = card;
  const name = attendanceDisplayName(person);

  return (
    <article className="result-card" aria-labelledby="result-name">
      <div className="result-head">
        <Avatar user={{ name }} size={72} />
        <div>
          <h2 id="result-name" className="result-name">
            {name}
          </h2>
          <div className="result-pills">
            {person.roles.map(role => (
              <Pill key={role} tone={ROLE_TONE[role] ?? 'neutral'} dot={false}>
                {CAMP_ROLE_LABELS[role]}
              </Pill>
            ))}
            <StatusPill status={person.status} />
            {card.waiverUnsigned && <Pill tone="warn">Waiver not signed</Pill>}
          </div>
        </div>
      </div>
      {onSiteSince && (
        <p className="result-since">On site since {formatCampTime(onSiteSince, timeZone, clockFormat)}</p>
      )}
      <div className="result-action">{children}</div>
    </article>
  );
}
