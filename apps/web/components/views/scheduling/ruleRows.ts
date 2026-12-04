import type { RuleRecord } from '@buxa/contracts';
import { describeRule, RULE_KIND_LABEL, ruleRecordValues } from '@buxa/shared';
import type { RuleRow } from '@/components/components/scheduling';

/** The saved rules as the list shows them: the kind, what it says, and the values its edit form starts from. */
export function toRuleRows(
  records: readonly RuleRecord[],
  poolName: (id: string) => string,
  timeZone: string,
): RuleRow[] {
  return records.map(record => ({
    id: record.id,
    kind: RULE_KIND_LABEL[record.rule.kind],
    description: describeRule(record.rule, poolName),
    initial: ruleRecordValues(record, timeZone),
  }));
}
