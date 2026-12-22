import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { can } from '@buxa/domain';
import { campContext } from '@buxa/server/composers/index.server';
import { getRuntime } from '@buxa/server/shared/runtime';
import { AssistantPage } from '@/components/views/assistant';

export const metadata: Metadata = { title: 'Assistant' };

/** Assistant settings and recent activity. Needs org:update (admin and owner). */
export default async function Page() {
  const { actor } = await campContext();
  if (!can(actor, 'org:update')) {
    notFound();
  }

  return <AssistantPage settings={await getRuntime().services.assistant.settings(actor)} />;
}
