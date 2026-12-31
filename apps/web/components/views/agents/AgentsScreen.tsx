'use client';

import { useState } from 'react';
import { Notice, PageHeader } from '@/components/components';
import { Segmented } from '@/components/elements';
import { AgentRules } from './AgentRules';
import { AgentRun } from './AgentRun';
import { AgentTree } from './AgentTree';

type View = 'tree' | 'rules' | 'run';

const VIEWS: { value: View; label: string }[] = [
  { value: 'tree', label: 'Agent tree' },
  { value: 'rules', label: 'Rules' },
  { value: 'run', label: 'Live run' },
];

export function AgentsScreen() {
  const [view, setView] = useState<View>('tree');

  return (
    <div className="page stack">
      <PageHeader title="Agents" subtitle="Agents propose. A person decides." />
      <Notice tone="info" title="Sample data" body="No agent is connected yet. Nothing here runs or is saved." />
      <Segmented<View> label="Agent screens" value={view} onChange={setView} options={VIEWS} />
      {view === 'tree' ? <AgentTree /> : view === 'rules' ? <AgentRules /> : <AgentRun />}
    </div>
  );
}
