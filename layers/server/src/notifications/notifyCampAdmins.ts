import type { PoolClient } from 'pg';
import { ROUTES } from '@buxa/shared/config/routes';
import type { NotificationKind } from './rules';

/** What a notification says and where it leads. The link is a camp route (the notifications table only accepts /camp/ links). */
export interface CampNotice {
  kind: NotificationKind;
  title: string;
  link: string;
}

/** The notice for a scheduled check-out that closed `closed` visits. Its link leads to the attendance log, to correct the times. */
export function autoCheckOutNotice(closed: number): CampNotice {
  const campers = closed === 1 ? '1 camper was' : `${closed} campers were`;

  return {
    kind: 'people',
    title: `23:00 check-out: ${campers} checked out automatically. Review the times in the attendance log.`,
    link: ROUTES.attendance,
  };
}

/**
 * Writes one notification row for each owner and admin of the camp, in the caller's transaction. Staff and viewers are not told:
 * the correction tool is theirs (attendance:override).
 */
export async function notifyCampAdmins(
  db: Pick<PoolClient, 'query'>,
  orgId: string,
  notice: CampNotice,
): Promise<void> {
  await db.query(
    `INSERT INTO notifications (org_id, user_id, kind, title, link)
     SELECT om.org_id, om.user_id, $2, $3, $4 FROM org_members om
      WHERE om.org_id = $1 AND om.role IN ('owner', 'admin')`,
    [orgId, notice.kind, notice.title, notice.link],
  );
}
