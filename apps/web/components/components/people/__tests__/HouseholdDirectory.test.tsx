import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Household } from '@buxa/contracts';
import { HouseholdDirectory } from '@/components/components/people';
import { householdRoleLabel } from '@/components/components/people/householdRoles';

const cole: Household = {
  id: 'h-1',
  name: 'The Coles',
  members: [
    {
      personId: 'p-1',
      givenName: 'Ana',
      familyName: 'Cole',
      roles: ['guardian'],
      relationship: 'Mother',
      isGuardian: true,
      canPickup: true,
    },
    {
      personId: 'p-2',
      givenName: 'Ben',
      familyName: 'Cole',
      roles: ['camper'],
      relationship: 'Son',
      isGuardian: false,
      canPickup: false,
    },
  ],
};
const restricted: Household = {
  id: 'h-3',
  name: 'The Parks',
  members: [
    { ...cole.members[0], personId: 'p-3', canPickup: false },
    { ...cole.members[1], personId: 'p-4' },
  ],
};
const stone: Household = { id: 'h-2', name: 'Stone family', members: [] };

describe('HouseholdDirectory', () => {
  it('shows a card per family with its children, adults, pick-up status and a link to the household', () => {
    const html = renderToStaticMarkup(<HouseholdDirectory households={[cole, stone]} query="" />);
    expect(html).toContain('The Coles');
    expect(html).toContain('Stone family');
    expect(html).toContain('Ana Cole');
    expect(html).toContain('1 child · 1 guardian');
    expect(html).toContain('Can collect');
    expect(html).toContain('href="/camp/households/h-1"');
    expect(html).toContain('href="/camp/households/h-2"');
    expect(html).not.toContain('Pick-up restrictions');
  });

  it('marks a family with a guardian who may not collect, and offers the filter', () => {
    const html = renderToStaticMarkup(<HouseholdDirectory households={[restricted]} query="" />);
    expect(html).toContain('household-card--restricted');
    expect(html).toContain('No pick-up');
    expect(html).toContain('Pick-up restrictions');
  });

  it('shows no custody information to a viewer, who gets no flags', () => {
    const hidden = {
      ...restricted,
      members: restricted.members.map(m => ({ ...m, isGuardian: null, canPickup: null })),
    };
    const html = renderToStaticMarkup(<HouseholdDirectory households={[hidden]} query="" />);
    expect(html).not.toContain('pick-up');
    expect(html).not.toContain('Can collect');
    expect(html).toContain('1 child · 1 adult');
  });

  it('has no new household button and no add button', () => {
    const html = renderToStaticMarkup(<HouseholdDirectory households={[cole, stone]} query="" />);
    expect(html).not.toMatch(/new household|add household|add a household/i);
    expect(html).not.toContain('Add person');
  });

  it('searches by family or member name', () => {
    const byFamily = renderToStaticMarkup(<HouseholdDirectory households={[cole, stone]} query="stone" />);
    expect(byFamily).toContain('Stone family');
    expect(byFamily).not.toContain('The Coles');
    const byMember = renderToStaticMarkup(<HouseholdDirectory households={[cole, stone]} query="ana co" />);
    expect(byMember).toContain('The Coles');
    expect(byMember).not.toContain('Stone family');
  });

  it('says so when no household matches the search, and when the camp has none yet', () => {
    expect(renderToStaticMarkup(<HouseholdDirectory households={[cole]} query="zzz" />)).toContain(
      'No household matches that search.',
    );
    expect(renderToStaticMarkup(<HouseholdDirectory households={[]} query="" />)).toContain('No households yet.');
  });
});

describe('householdRoleLabel', () => {
  it('reads a camper as Child, and an adult by the Responsibility words, or the camp role when the flag is hidden', () => {
    const base = { canPickup: false };
    expect(householdRoleLabel({ ...base, roles: ['camper'], isGuardian: false })).toBe('Child');
    expect(householdRoleLabel({ ...base, roles: ['guardian'], isGuardian: true })).toBe('Guardian, no pick-up');
    expect(householdRoleLabel({ roles: ['guardian'], isGuardian: true, canPickup: true })).toBe(
      'Guardian, can collect the child',
    );
    expect(householdRoleLabel({ ...base, roles: ['guardian'], isGuardian: false })).toBe('Parent');
    expect(householdRoleLabel({ roles: ['guardian'], isGuardian: null, canPickup: null })).not.toBe('');
  });
});
