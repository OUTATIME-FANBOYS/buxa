import { describe, expect, it } from 'vitest';
import { editDistance, matchTier, rankByName } from '@/components/components/kanban/dialogs/fuzzyMatch';

const names = (people: { name: string }[]) => people.map(p => p.name);

describe('fuzzy matcher', () => {
  it('matches a subsequence of the name, so "rsa" finds Rosa Delgado', () => {
    expect(matchTier('rsa', 'Rosa Delgado')).toBe(2);
  });

  it('tolerates one typo in a name of 5 or more letters, so "lindqist" finds Hannah Lindqvist', () => {
    expect(matchTier('lindqist', 'Hannah Lindqvist')).not.toBeNull();
    expect(matchTier('lindqist', 'Hannah Lindqvist')).toBe(2);
    // A pure typo with no subsequence match still counts: one substituted letter.
    expect(matchTier('lindqxvist', 'Hannah Lindqvist')).toBe(3);
  });

  it('ranks a name that starts with the typed text first, so "tom" puts Tom Achebe ahead of other Toms', () => {
    const people = [{ name: 'Dolores Tomas' }, { name: 'Ana Tomsen' }, { name: 'Tom Achebe' }];
    expect(names(rankByName('tom', people))).toEqual(['Tom Achebe', 'Ana Tomsen', 'Dolores Tomas']);
  });

  it('matches nothing for an unrelated string', () => {
    expect(matchTier('zqx', 'Rosa Delgado')).toBeNull();
    expect(rankByName('zqx', [{ name: 'Rosa Delgado' }, { name: 'Bo Chen' }])).toEqual([]);
  });

  it('ignores case and accents', () => {
    expect(matchTier('ROSA', 'rosa delgado')).toBe(0);
    expect(matchTier('jose', 'José Díaz')).toBe(0);
  });

  it('ranks a later word that starts with the typed text above a subsequence match', () => {
    const people = [{ name: 'Rory Sanchez' }, { name: 'Ana Rosado' }];
    // "rosa" starts the second word of "Ana Rosado" (tier 1); "Rory Sanchez" only has r, o, s, a in order (tier 2).
    expect(names(rankByName('rosa', people))).toEqual(['Ana Rosado', 'Rory Sanchez']);
  });

  it('sorts ties A to Z', () => {
    const people = [{ name: 'Tom Bell' }, { name: 'Tom Achebe' }, { name: 'Tom Clark' }];
    expect(names(rankByName('tom', people))).toEqual(['Tom Achebe', 'Tom Bell', 'Tom Clark']);
  });

  it('matches everyone, A to Z, for an empty search', () => {
    const people = [{ name: 'Bo Chen' }, { name: 'Ana Lopez' }];
    expect(names(rankByName('   ', people))).toEqual(['Ana Lopez', 'Bo Chen']);
  });

  it('does not typo-match a short query or a short word', () => {
    // "bem" is three letters, so no typo tolerance applies, and "m" is not in "Ben Lee".
    expect(matchTier('bem', 'Ben Lee')).toBeNull();
    // "Tom" has three letters, so a one-edit typo of it does not count.
    expect(matchTier('tim', 'Tom Lee')).toBeNull();
  });

  it('computes edit distance', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('lindqist', 'lindqvist')).toBe(1);
    expect(editDistance('', 'abc')).toBe(3);
  });
});
