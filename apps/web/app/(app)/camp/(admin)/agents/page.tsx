import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AgentsScreen } from '@/components/views/agents';
import { canSeeAgentScreens } from '@buxa/server/composers/index.server';

export const metadata: Metadata = { title: 'Agents' };

/** The agent screens: who routes where, the rules agents follow, and one run a person can step into. Sample data only. */
export default async function Page() {
  if (!(await canSeeAgentScreens())) {
    notFound();
  }

  return <AgentsScreen />;
}
