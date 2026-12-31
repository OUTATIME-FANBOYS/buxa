import type { Member } from '@buxa/contracts';
import {
  FAMILY_GAP_LABEL,
  HOME_NAME,
  MEMBER_OPTIONS,
  accessAboveRoles,
  accessBelowRoles,
  impliedAccess,
  portalsOf,
  type MemberOption,
  type PersonRole,
} from '@buxa/domain';
import { Avatar } from '@/components/elements';
import { Pill } from '@/components/elements';
import { ROLE_LABEL, ROLE_TONE, expiryDay, expiryState, fmt } from '@buxa/shared';
import { firstNameOf } from '@buxa/shared/names';
import { TeacherOptionToggle } from './TeacherOptionToggle';
import { RoleControl } from './AccessControls';
import { ValidityEditCells } from './ValidityEditCells';

/** The column heading for each teacher option a reader may change. */
const OPTION_LABEL: Record<MemberOption, string> = {
  'instructor.check_in_out': 'Check-in and check-out',
  'projects.read': 'Project boards',
};

/**
 * When a person's access runs, as plain text: "Always on" with no end date, "Until <day>" before it, "Ended <day>" after.
 * The server already refuses an ended member; this only tells the reader why.
 */
function validityText(expiresAt: string | null, now: Date): string {
  if (!expiresAt) {
    return 'Always on';
  }
  const day = fmt(expiryDay(expiresAt), true);

  return expiryState(expiresAt, now) === 'expired' ? `Ended ${day}` : `Until ${day}`;
}

/**
 * Email is shown only where the reader may see it (admins and above); everyone else sees names and roles.
 * `teacherOptions` is given only to a reader who may change a teacher's options: it lists each switch the reader may set, and whether it is on.
 * A teacher and option not in the list, and every other role, get no switch. A column appears only for an option with at least one switch.
 * `manage` is given while Manage access is on: each role and each validity becomes a dropdown, and an Edit column opens the full panel.
 * The reader's own row stays read-only, so nobody changes their own access.
 */
export function MembersTable({
  members,
  showEmail,
  teacherOptions,
  manage,
  familyPortalOn = false,
}: {
  members: readonly Member[];
  showEmail: boolean;
  teacherOptions?: readonly { userId: string; option: MemberOption; on: boolean }[];
  manage?: { currentUserId: string };
  /** The family portal is switched on. Off, nobody can open it, so it is not listed. */
  familyPortalOn?: boolean;
}) {
  const shownOptions = MEMBER_OPTIONS.filter(option => (teacherOptions ?? []).some(t => t.option === option));
  const switches = new Map((teacherOptions ?? []).map(t => [`${t.userId}|${t.option}`, t.on]));
  const now = new Date();

  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Name</th>
            {showEmail && <th>Email</th>}
            <th>Access</th>
            <th>Portals</th>
            {shownOptions.map(option => (
              <th key={option}>{OPTION_LABEL[option]}</th>
            ))}
            <th>Validity</th>
            {manage && <th>Edit</th>}
          </tr>
        </thead>
        <tbody>
          {members.map(m => (
            <tr key={m.id}>
              <td>
                <span className="row">
                  <Avatar user={{ name: m.name }} size={26} /> {firstNameOf(m.name)}
                </span>
              </td>
              {showEmail && <td>{m.email}</td>}
              <td>
                {manage ? (
                  <RoleControl member={m} isYou={m.id === manage.currentUserId} />
                ) : (
                  <Pill tone={ROLE_TONE[m.role]} dot={false}>
                    {ROLE_LABEL[m.role]}
                  </Pill>
                )}
                {accessAboveRoles(m.role, m.personRoles as PersonRole[]) && (
                  <span
                    className="buxa:block buxa:mt-[var(--s1)]"
                    title="Their roles no longer call for this much access. Lower it in the Access menu, or add the role back."
                  >
                    <Pill tone="warn" dot={false}>
                      Roles call for {ROLE_LABEL[impliedAccess(m.personRoles as PersonRole[])]}
                    </Pill>
                  </span>
                )}
                {accessBelowRoles(m.role, m.personRoles as PersonRole[]) && (
                  <span
                    className="buxa:block buxa:mt-[var(--s1)]"
                    title="Their role at camp calls for more access than they have. Change it in the Access menu."
                  >
                    <Pill tone="warn" dot={false}>
                      Role calls for {ROLE_LABEL[impliedAccess(m.personRoles as PersonRole[])]}
                    </Pill>
                  </span>
                )}
              </td>
              <td>
                {portalsOf(m.role, m.personRoles as PersonRole[], familyPortalOn && m.familyMissing.length === 0)
                  .map(home => HOME_NAME[home])
                  .join(', ') || 'None'}
                {familyPortalOn && m.personRoles.includes('guardian') && m.familyMissing.length > 0 && (
                  <span className="muted buxa:block">
                    {`Family needs ${m.familyMissing.map(gap => FAMILY_GAP_LABEL[gap]).join(', ')}`}
                  </span>
                )}
              </td>
              {shownOptions.map(option => {
                const key = `${m.id}|${option}`;

                return (
                  <td key={option}>
                    {switches.has(key) && (
                      <TeacherOptionToggle
                        userId={m.id}
                        option={option}
                        label={OPTION_LABEL[option]}
                        firstName={firstNameOf(m.name)}
                        on={switches.get(key) ?? false}
                      />
                    )}
                  </td>
                );
              })}
              {manage ? (
                <ValidityEditCells
                  member={m}
                  isYou={m.id === manage.currentUserId}
                  options={MEMBER_OPTIONS.filter(option => switches.has(`${m.id}|${option}`)).map(option => ({
                    option,
                    label: OPTION_LABEL[option],
                    on: switches.get(`${m.id}|${option}`) ?? false,
                  }))}
                />
              ) : (
                <td>{validityText(m.expiresAt, now)}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
