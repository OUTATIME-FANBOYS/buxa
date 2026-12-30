'use client';

import { useOptimistic, useState, useTransition } from 'react';
import { CLASS_MARKS, type ClassMark } from '@buxa/contracts';
import type { ClassRegisterRow } from '@buxa/server/classes/PgClassRegister';
import { markClassAttendance } from '@/actions/attendance';
import { Button } from '@/components/atoms';
import { Pill, Segmented } from '@/components/elements';

const LABELS: Record<ClassMark, string> = { present: 'Present', absent: 'Absent', excused: 'Excused' };
const OPTIONS = CLASS_MARKS.map(value => ({ value, label: LABELS[value] }));

/**
 * The register itself: everyone starts unmarked, "Mark all present" marks those still unmarked, then each exception is one tap.
 * Each tap saves at once; a mark that could not be saved goes back to what it was.
 */
export function ClassRegister({
  meetingId,
  rows,
  editable,
}: {
  meetingId: string;
  rows: ClassRegisterRow[];
  editable: boolean;
}) {
  const [shown, showMarks] = useOptimistic(rows, (current, change: { personIds: string[]; status: ClassMark }) =>
    current.map(row => (change.personIds.includes(row.personId) ? { ...row, status: change.status } : row)),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const mark = (personIds: string[], status: ClassMark, onlyUnmarked = false) =>
    startSaving(async () => {
      setError(null);
      showMarks({ personIds, status });
      const result = await markClassAttendance({ meetingId, personIds, status, onlyUnmarked });
      if (result.status === 'error') {
        setError(result.message);
      }
    });

  const unmarked = shown.filter(row => row.status === null).map(row => row.personId);
  const count = (status: ClassMark) => shown.filter(row => row.status === status).length;

  return (
    <section className="panel class-register" aria-label="Register">
      <div className="class-register-head">
        <p className="muted" aria-live="polite">
          {CLASS_MARKS.map(status => `${count(status)} ${LABELS[status].toLowerCase()}`).join(' · ')} ·{' '}
          {unmarked.length} unmarked
        </p>
        {editable && (
          <Button
            size="lg"
            icon="check"
            disabled={saving || unmarked.length === 0}
            onClick={() => mark(unmarked, 'present', true)}
          >
            Mark all present
          </Button>
        )}
      </div>
      {!editable && <p className="muted">This register cannot be changed now.</p>}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <ul className="class-register-list">
        {shown.map(row => (
          <li key={row.personId}>
            <div className="class-register-name">
              <span>{row.name}</span>
              {row.notCheckedIn && (
                <Pill tone="warn" size="sm">
                  Not checked in at the gate
                </Pill>
              )}
            </div>
            {editable ? (
              <Segmented<ClassMark | ''>
                label={`Attendance for ${row.name}`}
                value={row.status ?? ''}
                options={OPTIONS}
                onChange={status => status !== '' && mark([row.personId], status)}
              />
            ) : (
              <span>{row.status ? LABELS[row.status] : 'Not marked'}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
