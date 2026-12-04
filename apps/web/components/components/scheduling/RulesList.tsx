import type { RuleFormValues } from '@buxa/shared';
import { Empty } from '@/components/components/shared';
import { EditRuleButton } from './RuleDialogButtons';
import { DeleteRuleButton } from './DeleteRuleButton';
import type { RulePoolOption } from './RuleForm';

/** One saved rule as the list shows it: its kind, what it says in plain words, and the values its Edit form starts from. */
export interface RuleRow {
  id: string;
  kind: string;
  description: string;
  initial: RuleFormValues;
}

/** The camp's rules. Owner and admin change them here; the server applies them to every booking. */
export function RulesList({
  rules,
  pools,
  timeZone,
}: {
  rules: readonly RuleRow[];
  pools: readonly RulePoolOption[];
  timeZone: string;
}) {
  if (rules.length === 0) {
    return (
      <Empty
        icon="calendar-cog"
        title="No rules yet"
        body="Without rules, bookings are checked for units only. Add working hours, rest or opening hours to check more."
      />
    );
  }

  return (
    <div className="table-wrap">
      <table className="table">
        <caption className="sr-only">Camp rules</caption>
        <thead>
          <tr>
            <th scope="col">Kind</th>
            <th scope="col">What it says</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rules.map(rule => (
            <tr key={rule.id}>
              <td>{rule.kind}</td>
              <td>{rule.description}</td>
              <td>
                <div className="classes-actions">
                  <EditRuleButton
                    ruleId={rule.id}
                    label={rule.kind}
                    initial={rule.initial}
                    pools={pools}
                    timeZone={timeZone}
                  />
                  <DeleteRuleButton ruleId={rule.id} label={rule.kind} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
