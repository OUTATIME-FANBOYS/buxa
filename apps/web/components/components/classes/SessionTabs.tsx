'use client';

import { useRouter } from 'next/navigation';
import { SESSION_TAB_LABELS, type SessionTab } from '@buxa/shared';
import { sessionTabPath } from '@/config/routes';
import { Pill, Segmented } from '@/components/elements';

/**
 * The tabs on a session's page. Choosing one pushes its URL (`?tab=`), so the choice is in history and survives a refresh. The
 * caller passes only the tabs the person may see.
 */
export function SessionTabs({
  sessionId,
  tabs,
  active,
  counts = {},
}: {
  sessionId: string;
  tabs: readonly SessionTab[];
  active: SessionTab;
  /** A count to show beside a tab's label, keyed by tab (the Classes count). */
  counts?: Partial<Record<SessionTab, number>>;
}) {
  const router = useRouter();

  return (
    <Segmented<SessionTab>
      label="Session sections"
      value={active}
      options={tabs.map(tab => ({
        value: tab,
        label: SESSION_TAB_LABELS[tab],
        badge:
          counts[tab] === undefined ? null : (
            <Pill tone="neutral" size="sm" dot={false}>
              {counts[tab]}
            </Pill>
          ),
      }))}
      onChange={tab => router.push(sessionTabPath(sessionId, tab))}
      className="session-tabs"
    />
  );
}
