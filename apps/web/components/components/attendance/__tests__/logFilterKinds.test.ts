import { describe, expect, it } from 'vitest';
import type { PersonSummary } from '@buxa/contracts';
import type { LogFilterChoices } from '@buxa/shared';
import { applyChoice, appliedChips, type ChoiceFilterKind } from '@/components/components/shared/filters';
import { logFilterKinds } from '../logFilterKinds';

const people = [{ id: 'p-1', givenName: 'Ada', familyName: 'Lee' }] as unknown as PersonSummary[];
const choices: LogFilterChoices = {
  sessions: [
    { id: 's-1', name: 'Summer 1', startsOn: '2027-07-05', endsOn: '2027-07-18' },
    { id: 's-2', name: 'Summer 2', startsOn: '2027-07-19', endsOn: '2027-08-01' },
  ],
  classes: [
    { id: 'c-swim', name: 'Swim Juniors', sessionId: 's-1' },
    { id: 'c-robot', name: 'Robotics', sessionId: 's-2' },
  ],
  staff: [{ id: 'u-rosa', name: 'Rosa Diaz' }],
};

const kinds = logFilterKinds(people, choices);
const choice = (param: string): ChoiceFilterKind => {
  const kind = kinds.find((k): k is ChoiceFilterKind => k.type === 'choice' && k.param === param);
  if (!kind) {
    throw new Error(`no ${param} kind`);
  }

  return kind;
};
const blank = { sessionId: '', classId: '', personId: '', method: '', checkedInBy: '', status: '', from: '', to: '' };

describe('logFilterKinds', () => {
  it('offers the log filters in menu order, with the date range last', () => {
    expect(kinds.map(kind => kind.label)).toEqual([
      'Session',
      'Class',
      'Person',
      'Role',
      'Method',
      'Checked in by',
      'Status',
      'Date range',
    ]);
  });

  it('uses the URL parameter names the log already reads', () => {
    const params = kinds.map(kind => (kind.type === 'choice' ? kind.param : `${kind.fromParam}/${kind.toParam}`));

    expect(params).toEqual(['sessionId', 'classId', 'personId', 'role', 'method', 'checkedInBy', 'status', 'from/to']);
  });

  it('the class list follows the chosen session', () => {
    expect(
      choice('classId')
        .options({ ...blank, sessionId: 's-2' })
        .map(option => option.label),
    ).toEqual(['Robotics']);
    expect(choice('classId').options(blank)).toHaveLength(2);
  });

  it('choosing a session drops a class from another session, and keeps one still offered', () => {
    const session = choice('sessionId');
    const withSwim = { ...blank, classId: 'c-swim' };

    expect(applyChoice(session, withSwim, 's-2').classId).toBe('');
    expect(applyChoice(session, withSwim, 's-1').classId).toBe('c-swim');
  });

  it('shows the session and person by name, not by id', () => {
    const chips = appliedChips(kinds, { ...blank, sessionId: 's-1', personId: 'p-1', method: 'qr' });

    expect(chips.map(chip => [chip.label, chip.value])).toEqual([
      ['Session', 'Summer 1'],
      ['Person', 'Ada Lee'],
      ['Method', 'Badge'],
    ]);
  });
});

describe('choosing a session fills the date range with its dates', () => {
  it('sets From and To to the session dates', () => {
    const next = applyChoice(choice('sessionId'), blank, 's-2');
    expect(next).toMatchObject({ sessionId: 's-2', from: '2027-07-19', to: '2027-08-01' });
  });

  it('leaves the dates alone when the session is cleared', () => {
    const picked = { ...blank, sessionId: 's-1', from: '2027-07-05', to: '2027-07-18' };
    expect(applyChoice(choice('sessionId'), picked, '')).toMatchObject({
      sessionId: '',
      from: '2027-07-05',
      to: '2027-07-18',
    });
  });
});
