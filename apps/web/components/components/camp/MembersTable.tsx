import type { Member } from '@buxa/contracts';
import { MEMBER_OPTIONS, type MemberOption } from '@buxa/domain';
import { Avatar } from '@/components/elements';
import { Pill } from '@/components/elements';
import { ROLE_LABEL, ROLE_TONE, expiryDay, expiryState, fmt } from '@buxa/shared';
import { firstNameOf } from '@buxa/shared/names';
import { TeacherOptionToggle } from './TeacherOptionToggle';

/** The column heading for each teacher option a reader may change. */
const OPTION_LABEL: Record<MemberOption, string> = {
  'instructor.check_in_out': 'Check-in and check-out',
  'projects.read': 'Project boards',
};

/**
 * Team access that has ended shows "Expired"; access ending within 14 days shows its date. A later end, or none, shows nothing.
 * The server already refuses an expired member; this pill only tells the reader why.
 */
function AccessEnds({ expiresAt, now }: { expiresAt: string | null; now: Date }) {
  if (!expiresAt) {
    return null;
  }
  const state = expiryState(expiresAt, now);
  if (state === 'expired') {
    return (
      <Pill tone="crit" dot={false}>
        Expired
      </Pill>
    );
  }
  if (state === 'soon') {
    return (
      <Pill tone="warn" dot={false}>
        {`Expires ${fmt(expiryDay(expiresAt), true)}`}
      </Pill>
    );
  }

  return null;
}

/**
 * Email is shown only where the reader may see it (admins and above); everyone else sees names and roles.
 * `teacherOptions` is given only to a reader who may change a teacher's options: it lists each switch the reader may set, and whether it is on.
 * A teacher and option not in the list, and every other role, get no switch. A column appears only for an option with at least one switch.
 */
export function MembersTable({
  members,
  showEmail,
  teacherOptions,
}: {
  members: readonly Member[];
  showEmail: boolean;
  teacherOptions?: readonly { userId: string; option: MemberOption; on: boolean }[];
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
            <th>Role</th>
            {shownOptions.map(option => (
              <th key={option}>{OPTION_LABEL[option]}</th>
            ))}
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
                <Pill tone={ROLE_TONE[m.role]} dot={false}>
                  {ROLE_LABEL[m.role]}
                </Pill>
                <AccessEnds expiresAt={m.expiresAt} now={now} />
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
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
