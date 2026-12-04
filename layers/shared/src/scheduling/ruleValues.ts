import type { Rule, RuleRecord } from '@buxa/contracts';
import type { RuleKind } from '@buxa/domain';
import { campDayOf, instantToWallTime } from './campWallTime';

/** A rule as the rule form fills it in. Times are camp wall-clock text (HH:MM and YYYY-MM-DD), as the form posts them. */
export interface RuleFormValues {
  kind: RuleKind;
  maxHours: number;
  minHours: number;
  subjectId: string;
  firstDay: string;
  lastDay: string;
  opens: string;
  closes: string;
}

/** The values a new rule starts from. */
export const EMPTY_RULE_VALUES: RuleFormValues = {
  kind: 'working-hours',
  maxHours: 10,
  minHours: 10,
  subjectId: '',
  firstDay: '',
  lastDay: '',
  opens: '08:00',
  closes: '18:00',
};

/**
 * A saved rule as form values, so the edit form opens with what is stored. Opening windows read back as the first and last day
 * they start on, with the opening and closing times of the first window.
 */
export function ruleFormValues(rule: Rule, timeZone: string): RuleFormValues {
  if (rule.kind === 'working-hours') {
    return { ...EMPTY_RULE_VALUES, kind: rule.kind, maxHours: rule.maxHours };
  }
  if (rule.kind === 'rest-period') {
    return { ...EMPTY_RULE_VALUES, kind: rule.kind, minHours: rule.minHours };
  }
  const windows = [...rule.windows].sort((a, b) => a.start - b.start);
  const first = windows[0];
  const last = windows[windows.length - 1];

  return {
    ...EMPTY_RULE_VALUES,
    kind: rule.kind,
    subjectId: rule.subjectId,
    firstDay: campDayOf(new Date(first.start).toISOString(), timeZone),
    lastDay: campDayOf(new Date(last.start).toISOString(), timeZone),
    opens: instantToWallTime(new Date(first.start).toISOString(), timeZone).slice(11, 16),
    closes: instantToWallTime(new Date(first.end).toISOString(), timeZone).slice(11, 16),
  };
}

/** The values for one stored rule record (the rule and its id), for the edit form. */
export const ruleRecordValues = (record: RuleRecord, timeZone: string): RuleFormValues =>
  ruleFormValues(record.rule, timeZone);
