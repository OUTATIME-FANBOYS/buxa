'use client';

import { useState } from 'react';
import type { Series } from '@buxa/contracts';
import { placementPath, sessionPath } from '@/config/routes';
import { Icon } from '@/components/atoms';
import { Menu, ServerActionButton } from '@/components/components/shared';
import { EditSeriesButton, type InstructorChoice, type SessionDates } from './forms';

/**
 * A class row's ⋯ menu: View days, Enrolments and Assign people as links, then Edit and Delete. Edit and Delete open their dialogs
 * from the menu, so the row shows no icon buttons of its own. Who may edit or delete is decided by the caller; Delete is staff only,
 * and Edit is offered to a teacher on the class too (name only).
 */
export function ClassRowMenu({
  series,
  sessionId,
  sessionName,
  sessionDates,
  instructors,
  canManage,
  canEdit,
}: {
  series: Series;
  sessionId: string;
  sessionName: string;
  sessionDates?: SessionDates;
  instructors: readonly InstructorChoice[];
  canManage: boolean;
  canEdit: boolean;
}) {
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);
  const sessionHref = sessionPath(sessionId);

  return (
    <>
      <Menu
        label={`More actions for ${series.name}`}
        align="end"
        triggerVariant="glass"
        triggerSize="sm"
        trigger={<Icon name="more" size={16} />}
        items={[
          {
            label: 'View days',
            icon: 'calendar-days',
            href: `${sessionHref}?days=${encodeURIComponent(series.id)}#days`,
          },
          {
            label: 'Enrolments',
            icon: 'users',
            href: `${sessionHref}?class=${encodeURIComponent(series.anchorClassId)}#enrolments`,
          },
          { label: 'Assign people', icon: 'user-plus', href: placementPath(sessionId) },
          canEdit && { label: 'Edit', icon: 'edit', onSelect: () => setDialog('edit') },
          canManage && { label: 'Delete class', icon: 'trash', danger: true, onSelect: () => setDialog('delete') },
        ]}
      />
      {dialog === 'edit' && (
        <EditSeriesButton
          series={series}
          sessionName={sessionName}
          sessionDates={sessionDates}
          instructors={instructors}
          detailsOnly={!canManage}
          initialOpen
          hideTrigger
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'delete' && (
        <ServerActionButton
          variant="deleteClass"
          seriesId={series.id}
          sessionId={sessionId}
          className={series.name}
          initialOpen
          hideTrigger
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
