'use client';

import { useId, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { parseCampLocal } from '@buxa/domain';
import type { ClockFormat } from '@buxa/domain';
import { campLocalInput, correctionRefusalMessage, formatCampDateTime } from '@buxa/shared';
import { correctVisit } from '@/actions/attendance';
import { DateTimeField } from '@/components/atoms';
import { FormPopUp } from '@/components/components/FormPopUp';
import { Notice } from '@/components/components/Notice';
import { Button } from '@/components/elements';

const FORM_ID = 'correct-visit-form';

/** A text field's value from the form. A file is never sent by these fields, so it reads as empty. */
const fieldText = (data: FormData, name: string): string => {
  const value = data.get(name);

  return typeof value === 'string' ? value : '';
};

/** The visit a correction is for: its id, who it is for, and its two times (the visit is closed, so both are set). */
export interface CorrectableVisit {
  id: string;
  personName: string;
  checkedInAt: string;
  checkedOutAt: string;
}

interface Props {
  visit: CorrectableVisit;
  timeZone: string;
  clockFormat: ClockFormat;
}

/**
 * "Correct times" on a closed visit (admin only: the log shows it only to attendance:override). It opens a dialog with the two
 * times in the camp's zone and a required reason. The server checks everything again and writes the audit entry.
 */
export function CorrectVisitButton({ visit, timeZone, clockFormat }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="glass"
        size="sm"
        icon="edit"
        aria-label={`Correct times for ${visit.personName}`}
        onClick={() => setOpen(true)}
      >
        Correct times
      </Button>
      {open ? (
        <CorrectVisitDialog
          visit={visit}
          timeZone={timeZone}
          clockFormat={clockFormat}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function CorrectVisitDialog({ visit, timeZone, clockFormat, onClose }: Props & { onClose: () => void }) {
  const router = useRouter();
  const reasonId = useId();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const trimmed = reason.trim();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || trimmed === '') {
      return;
    }
    const data = new FormData(event.currentTarget);
    const checkedIn = parseCampLocal(fieldText(data, 'checkedInAt'), timeZone);
    if (!checkedIn.ok) {
      setMessage(checkedIn.message);

      return;
    }
    const checkedOut = parseCampLocal(fieldText(data, 'checkedOutAt'), timeZone);
    if (!checkedOut.ok) {
      setMessage(checkedOut.message);

      return;
    }
    setBusy(true);
    setMessage(null);
    const outcome = await correctVisit({
      visitId: visit.id,
      checkedInAt: checkedIn.instant,
      checkedOutAt: checkedOut.instant,
      reason: trimmed,
    });
    setBusy(false);
    if (outcome.kind !== 'ok') {
      setMessage(outcome.message);

      return;
    }
    if (!outcome.value.ok) {
      setMessage(correctionRefusalMessage(outcome.value.reason));

      return;
    }
    onClose();
    router.refresh();
  };

  return (
    <FormPopUp
      title="Correct times"
      intro={`Now ${formatCampDateTime(visit.checkedInAt, timeZone, clockFormat)} to ${formatCampDateTime(visit.checkedOutAt, timeZone, clockFormat)}, in camp time (${timeZone}). The old and new times and your reason are kept in the audit log.`}
      formId={FORM_ID}
      submitLabel="Save"
      submitIcon="check"
      pending={busy}
      submitDisabled={trimmed === ''}
      onCancel={onClose}
    >
      <form
        id={FORM_ID}
        onSubmit={event => {
          void submit(event);
        }}
        aria-label="Correct the times of this visit"
        className="buxa:grid buxa:gap-[var(--s4)]"
      >
        {message ? <Notice tone="crit" title="The times were not changed" body={message} /> : null}
        <DateTimeField
          label="Checked in"
          name="checkedInAt"
          defaultValue={campLocalInput(visit.checkedInAt, timeZone)}
          isRequired
        />
        <DateTimeField
          label="Checked out"
          name="checkedOutAt"
          defaultValue={campLocalInput(visit.checkedOutAt, timeZone)}
          isRequired
        />
        <label className="field buxa:grid buxa:gap-[6px] buxa:content-start" htmlFor={reasonId}>
          <span className="field-label buxa:text-[length:var(--fs-b)] buxa:font-semibold buxa:text-[var(--text-2)]">
            Reason for the correction
            <span className="field-required" aria-hidden="true">
              {' *'}
            </span>
          </span>
          <textarea
            id={reasonId}
            rows={3}
            required
            aria-required="true"
            value={reason}
            onChange={event => setReason(event.target.value)}
            maxLength={500}
          />
          <span className="field-hint buxa:text-[length:var(--fs-s)] buxa:text-[var(--text-3)]">
            Say why the times were wrong. It is kept on the audit log.
          </span>
        </label>
      </form>
    </FormPopUp>
  );
}
