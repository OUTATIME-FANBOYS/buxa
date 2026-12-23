import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { can } from '@buxa/domain';
import { ROUTES } from '@buxa/shared/config/routes';
import { getRuntime } from '@buxa/server/shared/runtime';
import { campClock, campContext } from '@buxa/server/composers/index.server';
import { Button } from '@/components/atoms';
import { activityView, AssistantActivityLog } from '@/components/components/assistant';
import { PageHeader } from '@/components/components/shared';

export const metadata: Metadata = { title: 'Ask Buxa activity' };

/** Everything Ask Buxa has proposed and changed in this camp, for people with org:update. */
export default async function Page() {
  const { actor } = await campContext();
  if (!can(actor, 'org:update')) {
    notFound();
  }
  const { activity } = await getRuntime().services.assistant.settings(actor);

  return (
    <div className="page settings-page buxa:max-w-none!">
      <div>
        <Button variant="ghost" size="sm" icon="left" href={`${ROUTES.settings}#assistant`}>
          Back to settings
        </Button>
      </div>
      <PageHeader title="Ask Buxa activity" subtitle="Camp time. The newest 1,000 entries." />
      <AssistantActivityLog rows={activityView(activity, await campClock(actor))} />
    </div>
  );
}
