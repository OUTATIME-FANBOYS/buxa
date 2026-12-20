import { describe, expect, it } from 'vitest';
import { canCreateCamp, type Role } from '../src';

// Who may start a camp: owners and admins; a person with no camp yet may create their first. Signed out never may.
const camp = (role: Role, instructor?: boolean) => ({ role, instructor });

describe('canCreateCamp', () => {
  const cases: { label: string; who: Parameters<typeof canCreateCamp>[0]; hasAnyCamp: boolean; expected: boolean }[] = [
    { label: 'owner', who: { camp: camp('owner') }, hasAnyCamp: true, expected: true },
    { label: 'admin', who: { camp: camp('admin') }, hasAnyCamp: true, expected: true },
    { label: 'staff', who: { camp: camp('staff') }, hasAnyCamp: true, expected: false },
    { label: 'viewer', who: { camp: camp('viewer') }, hasAnyCamp: true, expected: false },
    {
      label: 'teacher (viewer with the instructor flag)',
      who: { camp: camp('viewer', true) },
      hasAnyCamp: true,
      expected: false,
    },
    { label: 'signed in with no camps yet', who: { camp: null }, hasAnyCamp: false, expected: true },
    { label: 'signed out', who: null, hasAnyCamp: false, expected: false },
    { label: 'signed out, camps exist', who: null, hasAnyCamp: true, expected: false },
    { label: 'signed in, camps exist, none in view', who: { camp: null }, hasAnyCamp: true, expected: false },
  ];

  it.each(cases)('$label: $expected', ({ who, hasAnyCamp, expected }) => {
    expect(canCreateCamp(who, hasAnyCamp)).toBe(expected);
  });
});
