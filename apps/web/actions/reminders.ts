'use server';
import {
  cancelReminderAction as cancelReminderActionImpl,
  reminderAction as reminderActionImpl,
} from '@buxa/server/composers/reminders/reminderActions';

// Server action wrappers for a session's reminders. Client components import this module, never @buxa/server.

export async function reminderAction(...args: Parameters<typeof reminderActionImpl>) {
  return reminderActionImpl(...args);
}

export async function cancelReminderAction(...args: Parameters<typeof cancelReminderActionImpl>) {
  return cancelReminderActionImpl(...args);
}
