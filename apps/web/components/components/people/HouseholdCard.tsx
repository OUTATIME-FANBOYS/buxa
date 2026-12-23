import Link from 'next/link';
import type { Household, HouseholdMember } from '@buxa/contracts';
import { CAMP_ROLE_LABELS } from '@buxa/domain';
import { householdPath } from '@/config/routes';
import { Avatar, Pill } from '@/components/elements';
import { Icon } from '@/components/atoms';
import { hasPickupRestriction, isChild } from './householdRoles';

const fullName = (member: HouseholdMember) => `${member.givenName} ${member.familyName}`;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "2 children · 2 guardians". Viewers get no guardian flag, so the adults are counted as adults. */
function summary(children: number, adults: readonly HouseholdMember[]): string {
  const allGuardians = adults.length > 0 && adults.every(adult => adult.isGuardian === true);

  return [
    count(children, 'child', 'children'),
    allGuardians ? count(adults.length, 'guardian', 'guardians') : count(adults.length, 'adult', 'adults'),
  ].join(' · ');
}

/** Whether a guardian may collect. Another adult is a "Parent"; a viewer, who gets no flags, sees nothing. */
function PickupPill({ member }: { member: HouseholdMember }) {
  if (member.isGuardian === null) {
    return null;
  }
  if (!member.isGuardian) {
    return (
      <Pill tone="neutral" dot={false}>
        Parent
      </Pill>
    );
  }

  return member.canPickup ? <Pill tone="ok">Can collect</Pill> : <Pill tone="crit">No pick-up</Pill>;
}

/** One family: its children first, then the adults and who may collect. The whole card opens the household. */
export function HouseholdCard({ household }: { household: Household }) {
  const children = household.members.filter(isChild);
  const adults = household.members.filter(member => !isChild(member));
  const restricted = hasPickupRestriction(household);

  return (
    <li className={`household-card${restricted ? ' household-card--restricted' : ''}`}>
      <div className="household-card__head">
        <div>
          <h2>
            <Link className="household-card__link" href={householdPath(household.id)}>
              {household.name}
            </Link>
          </h2>
          <p className="muted">{summary(children.length, adults)}</p>
        </div>
        <Icon name="right" size={16} />
      </div>
      {household.members.length === 0 && <p className="muted">No members yet.</p>}
      {children.length > 0 && (
        <div className="household-card__children">
          <Pill tone="role-camper" dot={false}>
            {CAMP_ROLE_LABELS.camper}
          </Pill>
          <ul aria-label={`Children in ${household.name}`}>
            {children.map(child => (
              <li key={child.personId} className="household-chip">
                <span aria-hidden="true">
                  <Avatar user={{ name: fullName(child) }} size={24} />
                </span>
                <span title={fullName(child)}>{child.givenName}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {adults.length > 0 && (
        <div className="household-card__adults">
          <Pill tone="role-guardian" dot={false}>
            {CAMP_ROLE_LABELS.guardian}
          </Pill>
          <ul aria-label={`Adults in ${household.name}`}>
            {adults.map(adult => (
              <li key={adult.personId}>
                <span aria-hidden="true">
                  <Avatar user={{ name: fullName(adult) }} size={28} />
                </span>
                <span className="household-card__name">{fullName(adult)}</span>
                <PickupPill member={adult} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}
