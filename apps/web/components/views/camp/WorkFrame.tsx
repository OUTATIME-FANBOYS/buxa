import type { ReactNode } from 'react';
import { ROUTES } from '@/config/routes';
import { navGroupsFor, type NavViewer } from '@buxa/shared';
import { ArchivedBanner, Shell } from '@/components/components/camp';

interface Props {
  /** The sidebar for this person: their portal and the navigation actions they hold. `null` with no camp. */
  navViewer?: NavViewer | null;
  topBarStart?: ReactNode;
  /** Whatever the work pages need at the end of the top bar: search, save state, notifications, account. */
  topBarEnd?: ReactNode;
  /** An archived camp is shown read-only, with a banner saying so. */
  archived?: boolean;
  children: ReactNode;
}

/** The shell for work pages. The layout around it requires a session; the sidebar viewer is null until the person has a camp. */
export function WorkFrame({ navViewer = null, topBarStart, topBarEnd, archived = false, children }: Props) {
  return (
    <Shell nav={navGroupsFor(navViewer)} brandHref={ROUTES.camp} topBarStart={topBarStart} topBarEnd={topBarEnd}>
      {archived && <ArchivedBanner />}
      {children}
    </Shell>
  );
}
