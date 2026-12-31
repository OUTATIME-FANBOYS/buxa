import type { Metadata } from 'next';
import { RemindersScreen } from '@/components/views/reminders';

export const metadata: Metadata = { title: 'Reminders' };

/** A session's reminders. The screen checks the id, the permission and the feature flag. */
export default async function Page({ params }: { params: Promise<{ sessionId: string }> }) {
  return <RemindersScreen sessionId={(await params).sessionId} />;
}
