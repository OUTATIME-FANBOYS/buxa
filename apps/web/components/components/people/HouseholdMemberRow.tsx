import Link from 'next/link';
import type { HouseholdMember } from '@buxa/contracts';
import { Pill } from '@/components/elements';
import { personPath } from '@/config/routes';
import { UnlinkButton } from '@/components/components/people/forms';
import { householdRoleLabel, householdRoleTone } from './householdRoles';

/** One member of a household: their name, their responsibility as one tag, and how they are related. */
export function HouseholdMemberRow({
  member,
  householdId,
  canUpdate,
}: {
  member: HouseholdMember;
  householdId: string;
  canUpdate: boolean;
}) {
  const name = `${member.givenName} ${member.familyName}`;

  return (
    <li className="people-member">
      <div className="people-member-main">
        <Link href={personPath(member.personId)} className="row-title">
          {name}
        </Link>
        <Pill tone={householdRoleTone(member)} size="sm" dot={false}>
          {householdRoleLabel(member)}
        </Pill>
      </div>
      <div className="row">
        {member.relationship && <span className="muted">{member.relationship}</span>}
        {canUpdate && <UnlinkButton householdId={householdId} personId={member.personId} name={name} />}
      </div>
    </li>
  );
}
