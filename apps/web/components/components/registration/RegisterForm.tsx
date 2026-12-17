'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { decideSessionEligibility, formatMoney, MAX_AGE_LIMIT, toLocalDate, type ClockFormat } from '@buxa/domain';
import { type CustomField, type FormAttachment, type PlacementLine, type RegistrationSeries } from '@buxa/contracts';
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_HINT,
  fieldError,
  formatCampTime,
  idle,
  parentOnFile,
  seriesDaysLabel,
  type CamperRecord,
} from '@buxa/shared';
import { Button, Checkbox, DatePicker, FileField, RadioGroup, Select, TextField } from '@/components/atoms';
import { registrationFormFilePath, registrationFormPath } from '@/config/routes';
import { previewPlacementAction, submitRegistrationAction } from '@/actions/registration';
import { ActionMessage } from '@/components/components/classes/forms';
import { ChildPicker } from './ChildPicker';

/*
 * Records one family's registration on a published form. The family's children are chosen first (from People), then the sessions
 * each child takes: one tick per session. The server places each child in a class of that session (one that fits their age and has
 * a free place, else the waitlist of the first class that fits). The preview shows that placement as the family ticks, from the same
 * rule the server runs on submit. The names are `selections` (camperId|sessionId), `standard.<key>` and `custom.<key>`. In a dialog
 * (`variant="dialog"`) the buttons belong to the dialog's pinned footer, tied by `id`.
 */

const CHOICE_AS_RADIOS = 4;
const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

export interface RegisterSession {
  id: string;
  name: string;
  series: readonly RegistrationSeries[];
  /** The session's first day (YYYY-MM-DD), the day its ages are taken on. Null when no class has a day yet. */
  startsOn?: string | null;
  /** The session's price per child (issue #459), or null when it has none. */
  priceMinor?: number | null;
  priceCurrency?: string | null;
  /** The session's age range (issue #459), or null when it sets none. */
  ageMin?: number | null;
  ageMax?: number | null;
}

/** "Ages 5 to 12, $450.00 per child." The terms a family sees before choosing; blank parts are left out. The price is shown only: nothing is charged. */
function sessionTerms(session: RegisterSession): string {
  const parts: string[] = [];
  if (session.ageMin != null || session.ageMax != null) {
    const low = session.ageMin ?? 0;
    const high = session.ageMax ?? MAX_AGE_LIMIT;
    parts.push(high >= MAX_AGE_LIMIT ? `Ages ${low} and over` : `Ages ${low} to ${high}`);
  }
  if (session.priceMinor != null && session.priceCurrency != null) {
    parts.push(`${formatMoney(session.priceMinor, session.priceCurrency)} per child`);
  }

  return parts.length > 0 ? `${parts.join(', ')}.` : '';
}

/**
 * Why one child may not buy the session, in plain words, or null when they may (issue #459). The server checks again on submit;
 * this shows the family the answer before they choose a class.
 */
function sessionRefusal(session: RegisterSession, child: RegisterCamper, timeZone: string): string | null {
  const range =
    session.ageMin == null && session.ageMax == null
      ? null
      : { minAge: session.ageMin ?? 0, maxAge: session.ageMax ?? MAX_AGE_LIMIT };
  const firstDay = session.series.flatMap(s => s.occurrences)[0];
  const sessionDay = session.startsOn ?? (firstDay ? toLocalDate(new Date(firstDay.startsAt), timeZone) : null);
  if (sessionDay === null) {
    return null;
  }
  const decision = decideSessionEligibility({ dateOfBirth: child.dateOfBirth, sessionDay, ageRange: range });
  if (decision.kind === 'eligible') {
    return null;
  }
  if (decision.reason === 'age_unknown') {
    return `Add ${child.name}'s date of birth in People before buying ${session.name}.`;
  }

  return `${child.name} is ${decision.age} on the day ${session.name} starts, so this session is not open to them.`;
}
/** A child a family can register, with the details the form fills in from the person record (see CamperRecord). */
export type RegisterCamper = CamperRecord;

/** A section heading with its required mark: one asterisk, the field's own label carries no mark. */
function SectionTitle({ id, required, children }: { id: string; required?: boolean; children: string }) {
  return (
    <h3 id={id} className="form-section__title">
      {children}
      {required ? (
        <span className="field-required" aria-hidden="true">
          {' *'}
        </span>
      ) : null}
    </h3>
  );
}

/** "3 left", or "Full: waitlist" when the series has no place (the family is put on the waitlist). */
function seatLabel(series: Pick<RegistrationSeries, 'capacity' | 'seatsTaken'>): string {
  const left = series.capacity - series.seatsTaken;

  return left > 0 ? `${left} ${left === 1 ? 'place' : 'places'} left` : 'Full: waitlist';
}

/** The series' clock times, from its first active day (camp time), as the Classes table shows them. */
function timesLabel(series: RegistrationSeries, timeZone: string, clockFormat: ClockFormat): string {
  const first = series.occurrences[0];
  if (!first) {
    return `${series.startTime} to ${series.endTime}`;
  }

  return `${formatCampTime(first.startsAt, timeZone, clockFormat)} to ${formatCampTime(first.endsAt, timeZone, clockFormat)}`;
}

function ageLabel(series: Pick<RegistrationSeries, 'ageRange'>): string {
  const { minAge, maxAge } = series.ageRange;
  if (minAge === 0 && maxAge >= MAX_AGE_LIMIT) {
    return 'All ages';
  }

  return maxAge >= MAX_AGE_LIMIT ? `Ages ${minAge}+` : `Ages ${minAge} to ${maxAge}`;
}

/** One child's chosen session. */
interface Choice {
  camperId: string;
  sessionId: string;
}

/** The preview's sentence for one child and session, in plain words. */
function placementSentence(line: PlacementLine): string {
  if (line.kind === 'placed') {
    return `${line.childName} will be placed in ${line.className} (${line.sessionName}).`;
  }
  if (line.kind === 'waitlisted') {
    return `${line.childName} will be waitlisted for ${line.className} (${line.sessionName}): no class that fits has a free place.`;
  }

  return line.message ?? `${line.childName} cannot be placed in ${line.sessionName}.`;
}

export function RegisterForm({
  formId,
  id,
  variant = 'page',
  sessions,
  campers,
  timeZone,
  clockFormat,
  fields,
  attachments = [],
  onPendingChange,
  onSaved,
}: {
  formId: string;
  /** The form element's id, for a dialog footer's submit button to name with its `form` attribute. */
  id?: string;
  variant?: 'page' | 'dialog';
  sessions: readonly RegisterSession[];
  /** The children a family can register: people with the camper role. */
  campers: readonly RegisterCamper[];
  timeZone: string;
  clockFormat: ClockFormat;
  fields: readonly CustomField[];
  /** The files the form offers to download. Each link names the session the family is registering for (see downloadSessionId). */
  attachments?: readonly FormAttachment[];
  onPendingChange?: (pending: boolean) => void;
  /** Runs with the server's message when the registration is recorded (a pop-up closes and toasts it). */
  onSaved?: (message: string) => void;
}) {
  const [state, formAction, pending] = useActionState(submitRegistrationAction, idle);
  const formRef = useRef<HTMLFormElement>(null);
  const inDialog = variant === 'dialog';
  const [childIds, setChildIds] = useState<string[]>([]);
  const [picks, setPicks] = useState<Choice[]>([]);

  useEffect(() => {
    if (state.status === 'error' && state.fieldErrors) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [state]);

  useEffect(() => {
    onPendingChange?.(pending);
  }, [pending, onPendingChange]);
  useEffect(() => {
    if (state.status === 'success') {
      onSaved?.(state.message ?? 'Registration recorded.');
    }
  }, [state, onSaved]);

  // A child taken off the tags also loses the classes chosen for them, so the submission never carries a removed child.
  function setChildren(ids: string[]) {
    setChildIds(ids);
    setPicks(current => current.filter(p => ids.includes(p.camperId)));
  }

  function toggleSession(camperId: string, sessionId: string, on: boolean) {
    setPicks(current => {
      const rest = current.filter(p => !(p.camperId === camperId && p.sessionId === sessionId));

      return on ? [...rest, { camperId, sessionId }] : rest;
    });
  }

  // The live preview: where each chosen child would go. It is the server's rule (the same placement the submit runs), read only.
  const pickKey = picks
    .map(p => `${p.camperId}|${p.sessionId}`)
    .sort()
    .join(',');
  const [preview, setPreview] = useState<PlacementLine[] | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  useEffect(() => {
    if (pickKey === '') {
      setPreview(null);
      setPreviewError(null);

      return;
    }
    let current = true;
    const chosen = pickKey.split(',').map(key => {
      const [camperId, sessionId] = key.split('|');

      return { camperId, sessionId };
    });
    previewPlacementAction(formId, chosen)
      .then(result => {
        if (!current) {
          return;
        }
        setPreview(result.ok ? result.lines : null);
        setPreviewError(result.ok ? null : result.message);
      })
      .catch(() => {
        if (current) {
          setPreview(null);
          setPreviewError('Could not show where the children would go.');
        }
      });

    return () => {
      current = false;
    };
  }, [formId, pickKey]);

  const err = (name: string) => fieldError(state, name);
  const chosenChildren = campers.filter(c => childIds.includes(c.id));
  // The lead child fills in the camper details and the parent or guardian: the first child with a class chosen, else the first child
  // chosen. The picks are posted with the lead's first, so the server reads the same child (its first selection) on submit.
  const leadId = childIds.find(id => picks.some(p => p.camperId === id)) ?? childIds[0];
  const lead = campers.find(c => c.id === leadId) ?? null;
  const rank = (camperId: string) => (camperId === leadId ? 0 : childIds.indexOf(camperId) + 1);
  const orderedPicks = [...picks].sort((a, b) => rank(a.camperId) - rank(b.camperId));
  const leadKey = lead?.id ?? 'none';
  const parent = lead?.parent ?? null;
  const parentFilled = parentOnFile(parent);
  // The parent's date of birth is read only once it is on file; a parent on file without one asks for it.
  const parentBirthOnFile = parentFilled && parent?.dateOfBirth != null;
  // The session a family's download is for: the session of the first series they chose, else the form's first session.
  const downloadSessionId = sessions.find(s => picks.some(p => p.sessionId === s.id))?.id ?? sessions[0]?.id ?? null;

  return (
    <form
      id={id}
      ref={formRef}
      action={formAction}
      noValidate
      className={`${inDialog ? '' : 'panel '}class-form registration-register`}
    >
      <input type="hidden" name="formId" value={formId} />
      {orderedPicks.map(p => (
        <input
          key={`${p.camperId}|${p.sessionId}`}
          type="hidden"
          name="selections"
          value={`${p.camperId}|${p.sessionId}`}
        />
      ))}
      <p className="muted">Fields marked with an asterisk are required. Nothing is charged here.</p>

      <section className="form-section">
        {campers.length === 0 ? (
          <>
            <SectionTitle id="register-children" required>
              Children
            </SectionTitle>
            <p className="muted">
              No children are in People yet. Add the child there, with a household, and then come back.
            </p>
          </>
        ) : (
          <ChildPicker
            label="Children"
            people={campers}
            chosen={childIds}
            onChange={setChildren}
            error={chosenChildren.length === 0 ? err('selections') : undefined}
          />
        )}
      </section>

      {chosenChildren.length > 0 && (
        <section className="form-section" aria-labelledby="register-classes">
          <SectionTitle id="register-classes" required>
            Sessions
          </SectionTitle>
          <p className="muted">
            Choose the sessions for each child. Each child is placed in a class of the session that fits their age and
            has a free place, and is waitlisted for the first class that fits when all are full.
          </p>
          {err('selections') && (
            <span className="field-error" role="alert">
              {err('selections')}
            </span>
          )}
          {chosenChildren.map(child => (
            <fieldset key={child.id} className="form-section" aria-label={child.name}>
              {/* The child's name is for screen readers only: the ticks under it are the child's, and the name is not shown. */}
              <legend className="sr-only">{child.name}</legend>
              {sessions.map(session => {
                if (session.series.length === 0) {
                  return null;
                }
                const refusal = sessionRefusal(session, child, timeZone);
                const terms = sessionTerms(session);
                const selected = picks.some(p => p.camperId === child.id && p.sessionId === session.id);

                return (
                  <div key={session.id} className="check-group">
                    <Checkbox
                      isSelected={selected}
                      isDisabled={refusal !== null && !selected}
                      onChange={on => toggleSession(child.id, session.id, on)}
                    >
                      {session.name}
                    </Checkbox>
                    {terms && <span className="muted block">{terms}</span>}
                    {refusal && (
                      <span className="field-error" role="status">
                        {refusal}
                      </span>
                    )}
                    <ul className="muted">
                      {session.series.map(series => (
                        <li key={series.id}>
                          {`${series.name}. ${ageLabel(series)}. ${seriesDaysLabel(series.weekdays)}, ${timesLabel(series, timeZone, clockFormat)}, ${seatLabel(series)}`}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </fieldset>
          ))}
          {previewError && (
            <span className="field-error" role="alert">
              {previewError}
            </span>
          )}
          {preview && preview.length > 0 && (
            <div className="placement-preview" aria-live="polite">
              <p className="muted">Where they would go</p>
              <ul>
                {preview.map(line => (
                  <li key={`${line.camperId}|${line.sessionId}`}>{placementSentence(line)}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {attachments.length > 0 && (
        <section className="form-section" aria-labelledby="register-files">
          <SectionTitle id="register-files">Forms to download</SectionTitle>
          <ul className="form-files">
            {attachments.map(file => (
              <li key={file.id} className="form-file">
                <span className="form-file__name">{file.name}</span>
                {downloadSessionId ? (
                  <Button variant="glass" href={registrationFormFilePath(file.id, downloadSessionId)}>
                    Download
                  </Button>
                ) : (
                  <span className="muted">Choose a class to download this form.</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* The camper's details come from the first child chosen, and are read only: they change on the person's page. */}
      <section key={`camper-${leadKey}`} className="form-section" aria-labelledby="register-camper-details">
        <SectionTitle id="register-camper-details">Camper details</SectionTitle>
        <p className="muted">Filled in from the person&apos;s page. Change them there.</p>
        <div className="people-form-grid">
          <TextField
            label="First name"
            name="standard.camperFirstName"
            value={lead?.givenName ?? ''}
            isReadOnly
            isRequired
            error={err('standard.camperFirstName')}
            maxLength={80}
            autoComplete="off"
          />
          <TextField
            label="Last name"
            name="standard.camperLastName"
            value={lead?.familyName ?? ''}
            isReadOnly
            isRequired
            error={err('standard.camperLastName')}
            maxLength={80}
            autoComplete="off"
          />
        </div>
        <DatePicker
          label="Date of birth"
          name="standard.camperBirthDate"
          value={lead?.dateOfBirth ?? ''}
          isReadOnly
          isRequired
          error={err('standard.camperBirthDate')}
        />
      </section>

      {/* The parent or guardian is on the child's household. When none is on file, these are typed and saved to the household. */}
      <section key={`parent-${leadKey}`} className="form-section" aria-labelledby="register-parent">
        <SectionTitle id="register-parent">Parent or guardian</SectionTitle>
        <p className="muted">
          {lead === null
            ? 'Choose a child first, and their household’s parent or guardian is filled in here.'
            : parentFilled
              ? 'Filled in from the household. Change it on the person’s page.'
              : 'Not on file yet. It is saved to the household when the registration is recorded.'}
        </p>
        <TextField
          label="Name"
          name="standard.guardianName"
          value={parentFilled ? (parent?.name ?? '') : undefined}
          defaultValue={parentFilled ? undefined : (parent?.name ?? '')}
          isReadOnly={parentFilled}
          isRequired
          error={err('standard.guardianName')}
          maxLength={120}
          autoComplete="off"
        />
        {/* Date of birth and phone sit side by side. A parent on file with no date of birth gets the date typed here, and it is saved. */}
        <div className="form-pair">
          <DatePicker
            label="Date of birth"
            name="standard.guardianDateOfBirth"
            value={parentBirthOnFile ? (parent?.dateOfBirth ?? '') : undefined}
            defaultValue={parentBirthOnFile ? undefined : (parent?.dateOfBirth ?? '')}
            isReadOnly={parentBirthOnFile}
            isRequired
            error={err('standard.guardianDateOfBirth')}
          />
          <TextField
            label="Phone"
            type="tel"
            name="standard.guardianPhone"
            value={parentFilled ? (parent?.phone ?? '') : undefined}
            defaultValue={parentFilled ? undefined : (parent?.phone ?? '')}
            isReadOnly={parentFilled}
            isRequired
            error={err('standard.guardianPhone')}
            maxLength={32}
            autoComplete="off"
          />
        </div>
        <TextField
          label="Email"
          type="email"
          name="standard.guardianEmail"
          value={parentFilled ? (parent?.email ?? '') : undefined}
          defaultValue={parentFilled ? undefined : (parent?.email ?? '')}
          isReadOnly={parentFilled}
          error={err('standard.guardianEmail')}
          maxLength={254}
          autoComplete="off"
        />
      </section>

      {fields.length > 0 && (
        <section className="form-section" aria-labelledby="register-questions">
          <SectionTitle id="register-questions">Questions</SectionTitle>
          {fields.map(field => {
            const name = `custom.${field.key}`;
            const error = err(name);
            if (field.kind === 'document') {
              // A file, sent with the registration. A required one that is missing does not stop it: staff see Not received.
              return (
                <div key={field.key} className="document-field">
                  <FileField label={field.label} name={name} accept={ATTACHMENT_ACCEPT} error={error} />
                  <span className="field-hint">
                    {field.required ? 'Expected. ' : ''}
                    {ATTACHMENT_HINT}
                  </span>
                </div>
              );
            }
            if (field.kind === 'text') {
              return (
                <TextField
                  key={field.key}
                  label={field.label}
                  name={name}
                  error={error}
                  isRequired={field.required}
                  maxLength={2000}
                  autoComplete="off"
                />
              );
            }
            if (field.kind === 'date') {
              return (
                <DatePicker key={field.key} label={field.label} name={name} error={error} isRequired={field.required} />
              );
            }
            if (field.kind === 'yes_no') {
              return (
                <RadioGroup
                  key={field.key}
                  label={field.label}
                  name={name}
                  options={YES_NO}
                  error={error}
                  isRequired={field.required}
                />
              );
            }
            const options = field.options.map(value => ({ value, label: value }));

            return options.length <= CHOICE_AS_RADIOS ? (
              <RadioGroup
                key={field.key}
                label={field.label}
                name={name}
                options={options}
                error={error}
                isRequired={field.required}
              />
            ) : (
              <Select
                key={field.key}
                label={field.label}
                name={name}
                options={options}
                error={error}
                isRequired={field.required}
                placeholder="Choose"
              />
            );
          })}
        </section>
      )}

      <ActionMessage state={state} />
      {!inDialog && (
        <div className="classes-actions">
          <Button type="submit" variant="primary" disabled={pending} className="classes-target">
            {pending ? 'Recording...' : 'Record registration'}
          </Button>
          <Button variant="glass" className="classes-target" href={registrationFormPath(formId)}>
            Back to the form
          </Button>
        </div>
      )}
    </form>
  );
}
