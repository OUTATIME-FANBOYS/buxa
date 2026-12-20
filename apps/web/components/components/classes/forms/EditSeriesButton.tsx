'use client';

import { DialogActionButton } from '@/components/components';
import type { Series } from '@buxa/contracts';
import { ClassForm, type InstructorChoice, type SessionDates } from './ClassForm';

/**
 * Opens a series' edit in a dialog. It is the New class form, prefilled from the series (ClassForm with `series`): the same fields,
 * the same intro and the same footer, with Save class in place of Add class. A teacher on the series (detailsOnly) sees the name only.
 */
export function EditSeriesButton({
  series,
  sessionName,
  sessionDates,
  instructors,
  detailsOnly = false,
  initialOpen,
  onClose,
  hideTrigger,
}: {
  series: Series;
  sessionName: string;
  sessionDates?: SessionDates;
  instructors: readonly InstructorChoice[];
  detailsOnly?: boolean;
  /** Opens the dialog on first render, for a caller that opens it from a menu. */
  initialOpen?: boolean;
  onClose?: () => void;
  /** Renders only the dialog, with no trigger button. */
  hideTrigger?: boolean;
}) {
  const formId = `edit-series-${series.id}`;

  return (
    <DialogActionButton
      initialOpen={initialOpen}
      onClose={onClose}
      hideTrigger={hideTrigger}
      trigger={{
        variant: 'glass',
        size: 'sm',
        iconOnly: true,
        icon: 'edit',
        'aria-label': `Edit ${series.name}`,
        title: 'Edit class',
      }}
      shell="form"
      title="Edit class"
      formId={formId}
      submitLabel="Save class"
      pendingLabel="Saving..."
      submitIcon="save"
    >
      {api => (
        <ClassForm
          sessionId={series.sessionId}
          sessionName={sessionName}
          sessionDates={sessionDates}
          instructors={instructors}
          variant="dialog"
          formId={formId}
          series={series}
          detailsOnly={detailsOnly}
          onPendingChange={api.setPending}
          onSaved={api.succeed}
        />
      )}
    </DialogActionButton>
  );
}
