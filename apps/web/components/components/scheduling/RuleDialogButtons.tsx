'use client';

import { DialogActionButton } from '@/components/components/shared';
import { EMPTY_RULE_VALUES, type RuleFormValues } from '@buxa/shared';
import { RuleForm, type RulePoolOption } from './RuleForm';

const ADD_FORM_ID = 'add-rule-form';

/** The Rules page's Add rule button. It opens the rule form in a dialog. */
export function AddRuleButton({ pools, timeZone }: { pools: readonly RulePoolOption[]; timeZone: string }) {
  return (
    <DialogActionButton
      trigger={{ variant: 'primary', icon: 'plus', children: 'Add rule' }}
      shell="form"
      title="Add rule"
      formId={ADD_FORM_ID}
      submitLabel="Add rule"
      pendingLabel="Saving..."
      submitIcon="plus"
    >
      {api => (
        <RuleForm
          formId={ADD_FORM_ID}
          initial={EMPTY_RULE_VALUES}
          pools={pools}
          timeZone={timeZone}
          onPendingChange={api.setPending}
          onSaved={api.succeed}
        />
      )}
    </DialogActionButton>
  );
}

/** Changes one saved rule. The form opens with what is stored. */
export function EditRuleButton({
  ruleId,
  label,
  initial,
  pools,
  timeZone,
}: {
  ruleId: string;
  /** The rule's kind, for the button's name, for example "Working hours". */
  label: string;
  initial: RuleFormValues;
  pools: readonly RulePoolOption[];
  timeZone: string;
}) {
  const formId = `edit-rule-${ruleId}`;

  return (
    <DialogActionButton
      trigger={{ variant: 'secondary', size: 'sm', icon: 'edit', children: 'Edit', 'aria-label': `Edit ${label}` }}
      shell="form"
      title={`Edit ${label}`}
      formId={formId}
      submitLabel="Save rule"
      pendingLabel="Saving..."
      submitIcon="save"
    >
      {api => (
        <RuleForm
          formId={formId}
          ruleId={ruleId}
          initial={initial}
          pools={pools}
          timeZone={timeZone}
          onPendingChange={api.setPending}
          onSaved={api.succeed}
        />
      )}
    </DialogActionButton>
  );
}
