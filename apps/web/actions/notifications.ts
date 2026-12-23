'use server';

import { deleteNotificationsAction as deleteNotificationsImpl } from '@buxa/server/composers/notifications/deleteNotifications';
import { markNotificationsReadAction as markNotificationsReadImpl } from '@buxa/server/composers/notifications/markNotificationsRead';

// Server action wrapper for the notifications bell. Client components import this module, never @buxa/server.

export async function markNotificationsRead(ids: readonly string[] | null) {
  return markNotificationsReadImpl(ids);
}

export async function deleteNotifications(ids: readonly string[] | null) {
  return deleteNotificationsImpl(ids);
}
