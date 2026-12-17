import type { ReactNode } from 'react';
import type { Role } from '@buxa/domain';
import { ROUTES } from '@/config/routes';
import { navGroupsFor } from '@buxa/shared';
import { ArchivedBanner, Shell } from '@/components/components/camp';

interface Props {
  /** The role in the camp being worked in, or null when the person has no camp yet. Decides which camp items show. */
  role: Role | null;
  /** True in the instructor view (an instructor with viewer access). */
  teaching?: boolean;
  /** True when a teacher in the instructor view has project access (the projects.read option), so the Work items show. */
  projectAccess?: boolean;
  /** True when a teacher in the instructor view has check-in, so the Students item shows. */
  checkInAccess?: boolean;
  topBarStart?: ReactNode;
  /** Whatever the work pages need at the end of the top bar: search, save state, notifications, account. */
  topBarEnd?: ReactNode;
  /** An archived camp is shown read-only, with a banner saying so. */
  archived?: boolean;
  children: ReactNode;
}

/** The shell for work pages. The layout around it requires a session; the camp role is null until the person has a camp. */
export function WorkFrame({
  role,
  teaching = false,
  projectAccess = false,
  checkInAccess = false,
  topBarStart,
  topBarEnd,
  archived = false,
  children,
}: Props) {
  return (
    <Shell
      nav={navGroupsFor(role === null ? null : { role, teaching, projectAccess, checkInAccess })}
      brandHref={ROUTES.camp}
      topBarStart={topBarStart}
      topBarEnd={topBarEnd}
    >
      {archived && <ArchivedBanner />}
      {children}
    </Shell>
  );
}
