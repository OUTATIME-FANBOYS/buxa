'use server';

import { withOrg } from '@buxa/db';
import { isUuid } from '@buxa/domain';
import { getRuntime } from '../../shared/runtime';
import { currentActor } from '../common/camp';
import { deleteNotifications } from '../../notifications/notificationRows';

/**
 * Deletes the signed-in person's notifications: the given ids, or all their read ones when `ids` is null. Other people's rows
 * are not touched (row-level security). Ids that are not UUIDs are ignored.
 */
export async function deleteNotificationsAction(ids: readonly string[] | null): Promise<void> {
  const actor = await currentActor();
  if (!actor) {
    return;
  }
  const valid = ids === null ? null : ids.filter(isUuid);
  await withOrg(getRuntime().pool, actor.userId, actor.orgId, db => deleteNotifications(db, valid));
}
