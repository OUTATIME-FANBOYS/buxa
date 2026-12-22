'use client';

import { useId, useState, type ReactNode } from 'react';

/*
 * A labelled date and time. Plain HTML: a native datetime-local input, whose value is exactly the YYYY-MM-DDTHH:MM string the
 * server parses (the time is read in the camp's own zone, which the form says above the fields). Uncontrolled: it submits with
 * the form through `name`, and starts from `defaultValue`. The typed value is kept in the field's own state, so a failed save
 * (which makes React reset a form's uncontrolled inputs) does not empty it. `minValue` and `maxValue` (YYYY-MM-DDTHH:MM) grey out
 * the days outside them in the device's picker and mark a typed value outside them invalid.
 */
export interface DateTimeFieldProps {
  label: string;
  name: string;
  defaultValue?: string | null;
  /** Told each value as it is typed or picked, for a parent whose other fields depend on it. */
  onChange?: (value: string) => void;
  minValue?: string;
  maxValue?: string;
  /** Validation message. When set the field is invalid and the message replaces the hint. */
  error?: string | null;
  hint?: ReactNode;
  isRequired?: boolean;
  id?: string;
  autoFocus?: boolean;
}

export function DateTimeField({
  label,
  name,
  defaultValue,
  onChange,
  minValue,
  maxValue,
  error,
  hint,
  isRequired,
  id,
  autoFocus,
}: DateTimeFieldProps) {
  const generated = useId();
  const inputId = id ?? generated;
  const hintId = `${inputId}-hint`;
  const [value, setValue] = useState(defaultValue ?? '');

  return (
    <div className="select-field buxa:grid buxa:gap-[var(--s2)] buxa:min-w-0">
      <label
        className="field-label buxa:text-[length:var(--fs-b)] buxa:font-semibold buxa:text-[var(--text-2)]"
        htmlFor={inputId}
      >
        {label}
        {isRequired ? (
          <span className="field-required" aria-hidden="true">
            {' *'}
          </span>
        ) : null}
      </label>
      <input
        id={inputId}
        name={name}
        type="datetime-local"
        required={isRequired}
        aria-required={isRequired || undefined}
        autoFocus={autoFocus}
        value={value}
        onChange={e => {
          setValue(e.target.value);
          onChange?.(e.target.value);
        }}
        min={minValue}
        max={maxValue}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error || hint ? hintId : undefined}
        className="select-field__input buxa:min-w-0 buxa:aria-[invalid=true]:border-[var(--crit)]"
      />
      {error ? (
        <p id={hintId} className="field-error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="field-hint buxa:text-[length:var(--fs-b)] buxa:text-[var(--text-3)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
