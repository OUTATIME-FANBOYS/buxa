'use client';

import { useId, useState } from 'react';
import { DatePicker } from '@/components/atoms';
import type { InstructorWindow } from '@buxa/contracts';

export interface InstructorOption {
  id: string;
  name: string;
}

/**
 * Instructors for a class: a dropdown of the people with the instructor role, and the chosen ones as tags under it. The tags sit in
 * a box of fixed height that scrolls, so the dialog does not grow with each instructor added. Each chosen id is posted as an
 * `instructorIds` field, so the form submits them the way it did with checkboxes. Each chosen teacher also has two optional dates,
 * posted as `accessFrom:<id>` and `accessUntil:<id>`: outside them the teacher cannot see the class.
 */
export function InstructorPicker({
  instructors,
  defaultIds = [],
  defaultWindows = [],
  error,
}: {
  instructors: readonly InstructorOption[];
  defaultIds?: readonly string[];
  defaultWindows?: readonly InstructorWindow[];
  error?: string | null;
}) {
  const inputId = useId();
  const [chosen, setChosen] = useState<string[]>(() => defaultIds.filter(id => instructors.some(i => i.id === id)));
  const byId = new Map(instructors.map(i => [i.id, i.name] as const));
  const available = instructors.filter(i => !chosen.includes(i.id));

  const add = (id: string) => {
    if (id !== '' && !chosen.includes(id)) {
      setChosen([...chosen, id]);
    }
  };
  const remove = (id: string) => setChosen(chosen.filter(c => c !== id));

  return (
    <div className="select-field buxa:grid buxa:gap-[var(--s2)] buxa:min-w-0">
      <label
        className="field-label buxa:text-[length:var(--fs-b)] buxa:font-semibold buxa:text-[var(--text-2)]"
        htmlFor={inputId}
      >
        Instructors
      </label>
      {instructors.length === 0 ? (
        <p className="muted">No one has the teacher role yet. Add them under People, then come back.</p>
      ) : (
        <select
          id={inputId}
          className="select-field__input buxa:min-w-0"
          value=""
          onChange={e => add(e.target.value)}
          disabled={available.length === 0}
        >
          <option value="">{available.length === 0 ? 'Every teacher is chosen' : 'Add a teacher'}</option>
          {available.map(i => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      )}
      {chosen.length > 0 && (
        <ul className="instructor-tags" aria-label="Chosen teachers">
          {chosen.map(id => (
            <li key={id}>
              <button
                type="button"
                className="instructor-tag"
                onClick={() => remove(id)}
                aria-label={`Remove ${byId.get(id) ?? 'teacher'}`}
              >
                {byId.get(id) ?? ''}
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen.map(id => {
        const saved = defaultWindows.find(w => w.personId === id);
        const name = byId.get(id) ?? 'teacher';

        return (
          <div key={id} className="buxa:grid buxa:grid-cols-2 buxa:max-[480px]:grid-cols-1 buxa:gap-[var(--s3)]">
            <DatePicker
              compact
              label={`${name}: access from`}
              name={`accessFrom:${id}`}
              defaultValue={saved?.startsOn}
            />
            <DatePicker
              compact
              label={`${name}: access until`}
              name={`accessUntil:${id}`}
              defaultValue={saved?.endsOn}
            />
          </div>
        );
      })}
      {chosen.length > 0 && <p className="muted">Leave a date blank for no limit.</p>}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {chosen.map(id => (
        <input key={id} type="hidden" name="instructorIds" value={id} />
      ))}
    </div>
  );
}
