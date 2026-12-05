'use client';

import type { User } from '@buxa/contracts';
import {
  AppearanceCard,
  DisplayNameCard,
  EmailCard,
  TimeFormatCard,
  SETTINGS_GRID,
} from '@/components/components/camp/settings';
import { ProfileBadges } from '@/components/components/people/badge';
import type { ProfileBadgeRow } from '@buxa/shared';

/**
 * The signed-in person's profile: display name, email, time format and appearance. It belongs to the account, not a camp,
 * so it opens with or without one. Each card saves to the account on the server.
 * The badge section lists the person's own badge in the camp, and their children's for a guardian. It is empty with no camp.
 */
export function Profile({
  user,
  campName,
  badges,
}: {
  user: User;
  campName: string | null;
  badges: readonly ProfileBadgeRow[];
}) {
  return (
    <div className="page settings-page buxa:max-w-none!">
      <header className="page-head">
        <div className="page-title">
          <h1>Profile</h1>
        </div>
      </header>
      <div className={`settings-grid ${SETTINGS_GRID}`}>
        <DisplayNameCard firstName={user.firstName} lastName={user.lastName} />
        <EmailCard email={user.email} />
        <TimeFormatCard clockFormat={user.clockFormat ?? undefined} />
        <AppearanceCard />
      </div>
      <ProfileBadges badges={badges} campName={campName} />
    </div>
  );
}
