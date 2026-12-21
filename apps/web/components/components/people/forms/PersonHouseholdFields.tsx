import type { ReactNode } from 'react';
import { HiddenField, Select, TextField } from '@/components/atoms';
import { ADD_PERSON_INTRO, householdChoiceLabel, type HouseholdChoice } from '@buxa/shared';
import type { GuardianResponsibility } from '@buxa/contracts';

/** A household the person is joining that the form already knows (from a guardian's page). */
export interface HouseholdTarget {
  id: string;
  name: string;
}

/**
 * The responsibility choices, in the order the dropdown shows them: a parent who is not a guardian, then a guardian who cannot collect,
 * then a guardian who may. Pick-up is only offered with a guardian.
 */
export const RESPONSIBILITY_OPTIONS: readonly { value: GuardianResponsibility; label: string }[] = [
  { value: 'not_guardian', label: 'Parent, not a guardian' },
  { value: 'guardian', label: 'Guardian, no pick-up' },
  { value: 'guardian_pickup', label: 'Guardian, can collect the child' },
];

/**
 * The Household section, the same for a camper and for a parent or guardian. It holds the household email (`emailRow`), the household
 * choice and, only when the person starts a new household, its name. A parent or guardian also picks their responsibility for the child.
 * `household` is set when the person comes from a guardian's page, so they join that one household; the server checks the rest.
 *
 * `householdId` is controlled by the form: "" means a new household, so the New household name field shows only then. When the camp has no
 * households yet, the name is always asked for.
 */
export function PersonHouseholdFields({
  household,
  choices,
  householdId,
  onHouseholdIdChange,
  showRelationship,
  relationshipHint,
  defaultRelationship,
  responsibility,
  onResponsibilityChange,
  emailRow,
  err,
}: {
  household: HouseholdTarget | null;
  choices: readonly HouseholdChoice[];
  householdId: string;
  onHouseholdIdChange: (id: string) => void;
  showRelationship: boolean;
  /** The line under the relationship field. Defaults to what a camper or an edit needs. */
  relationshipHint?: string;
  defaultRelationship?: string;
  /** Shown for a parent or guardian; null hides the dropdown (a camper). */
  responsibility: GuardianResponsibility | null;
  onResponsibilityChange: (value: GuardianResponsibility) => void;
  emailRow: ReactNode;
  err: (name: string) => string | undefined;
}) {
  const askForNewName = !household && (choices.length === 0 || householdId === '');

  return (
    <fieldset className="plain person-section buxa:border-0 buxa:p-0 buxa:m-0 buxa:min-w-0 buxa:grid buxa:gap-[var(--s4)]">
      <legend className="person-legend">Household</legend>
      <p className="person-helper">{ADD_PERSON_INTRO}</p>
      {emailRow}
      {household ? (
        <>
          <HiddenField name="householdId" value={household.id} />
          <p>
            This person joins the <strong>{household.name}</strong> household.
          </p>
        </>
      ) : (
        <>
          {choices.length > 0 && (
            <Select
              label="Existing household"
              name="householdId"
              value={householdId}
              onChange={value => onHouseholdIdChange(value ?? '')}
              error={err('householdId')}
              hint="Join a household already in the camp. A child needs one with a parent or guardian in it."
              options={[
                { value: '', label: 'Not an existing household' },
                ...choices.map(h => ({ value: h.id, label: householdChoiceLabel(h) })),
              ]}
            />
          )}
          {askForNewName && (
            <TextField
              label="New household name"
              name="newHouseholdName"
              error={err('newHouseholdName') ?? (choices.length === 0 ? err('householdId') : undefined)}
              autoComplete="off"
              maxLength={120}
            />
          )}
        </>
      )}
      {responsibility !== null && (
        <Select
          label="Responsibility for the child"
          name="responsibility"
          value={responsibility}
          onChange={value => {
            if (value !== null) {
              onResponsibilityChange(value as GuardianResponsibility);
            }
          }}
          error={err('responsibility')}
          hint="Only a guardian gets the Family portal and sees the child. Pick-up is never on by default. Choose it on purpose."
          options={RESPONSIBILITY_OPTIONS.map(option => ({ ...option }))}
        />
      )}
      {showRelationship && (
        <TextField
          label="How they are related"
          name="relationship"
          defaultValue={defaultRelationship}
          error={err('relationship')}
          hint={relationshipHint ?? 'For example: son, daughter, mother, father. Needed when they join a household.'}
          autoComplete="off"
          maxLength={40}
        />
      )}
      {household && err('householdId') && (
        <p className="field-error" role="alert">
          {err('householdId')}
        </p>
      )}
    </fieldset>
  );
}
