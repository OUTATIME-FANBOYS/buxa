import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Member } from '@buxa/contracts';
import { MembersTable } from '@/components/components/camp';
import { ROLE_TONE } from '@buxa/shared';

const members = [
  {
    id: 'm-1',
    name: 'Rosa Delgado',
    email: 'rosa@example.com',
    role: 'owner',
    personRoles: [],
    personId: null,
    familyMissing: [],
  },
] as unknown as Member[];

describe('MembersTable', () => {
  it('shows names and roles, and the email only where the reader may see it', () => {
    const shown = renderToStaticMarkup(<MembersTable members={members} showEmail />);
    expect(shown).toContain('<th>Email</th>');
    expect(shown).toContain('rosa@example.com');
    const hidden = renderToStaticMarkup(<MembersTable members={members} showEmail={false} />);
    expect(hidden).not.toContain('rosa@example.com');
    expect(hidden).toContain('Rosa Delgado');
  });
  it('colours each role pill with its own class: owner violet, admin orange, staff green, viewer blue', () => {
    const roles = ['owner', 'admin', 'staff', 'viewer'] as const;
    const rows = roles.map((role, i) => ({
      id: `m-${i}`,
      name: `Person ${role}`,
      email: `${role}@example.com`,
      role,
      instructor: false,
      personRoles: [],
      personId: null,
      familyMissing: [],
      expiresAt: null,
    }));
    const html = renderToStaticMarkup(<MembersTable members={rows} showEmail={false} />);
    expect(html).toMatch(/pill tone-role-owner">Organizer</);
    expect(html).toMatch(/pill tone-role-admin">Admin</);
    expect(html).toMatch(/pill tone-role-staff">Staff</);
    expect(html).toMatch(/pill tone-role-viewer">Viewer</);
  });
  it('maps every camp role to a role tone', () => {
    expect(ROLE_TONE).toEqual({
      owner: 'role-owner',
      admin: 'role-admin',
      staff: 'role-staff',
      viewer: 'role-viewer',
    });
  });
  it('shows a check-in switch only for the teachers the reader may change, and no column without them', () => {
    const rows = [
      {
        id: 'm-t',
        name: 'Ana Ruiz',
        email: 'ana@example.com',
        role: 'viewer',
        instructor: true,
        personRoles: ['instructor'],
        personId: null,
        familyMissing: [],
      },
      {
        id: 'm-s',
        name: 'Sam Lee',
        email: 'sam@example.com',
        role: 'staff',
        instructor: false,
        personRoles: [],
        personId: null,
        familyMissing: [],
      },
    ] as unknown as Member[];
    const none = renderToStaticMarkup(<MembersTable members={rows} showEmail={false} />);
    expect(none).not.toContain('Check-in and check-out');
    expect(none).not.toContain('type="checkbox"');

    const withSwitch = renderToStaticMarkup(
      <MembersTable
        members={rows}
        showEmail={false}
        teacherOptions={[{ userId: 'm-t', option: 'instructor.check_in_out', on: true }]}
      />,
    );
    expect(withSwitch).toContain('Check-in and check-out');
    expect(withSwitch).not.toContain('Project boards');
    expect(withSwitch.match(/type="checkbox"/g)).toHaveLength(1);
    expect(withSwitch).toContain('Check-in and check-out, for');
    expect(withSwitch).toMatch(/type="checkbox"[^>]*checked/);
  });

  it('shows a Project boards column with its own switch for each teacher the reader may allow', () => {
    const rows = [
      {
        id: 'm-t',
        name: 'Tess Teacher',
        role: 'viewer',
        instructor: true,
        personRoles: ['instructor'],
        personId: null,
        familyMissing: [],
        expiresAt: null,
      },
    ] as unknown as Member[];
    const html = renderToStaticMarkup(
      <MembersTable
        members={rows}
        showEmail={false}
        teacherOptions={[{ userId: 'm-t', option: 'projects.read', on: false }]}
      />,
    );
    expect(html).toContain('Project boards');
    expect(html).not.toContain('Check-in and check-out');
    expect(html.match(/type="checkbox"/g)).toHaveLength(1);
    expect(html).toContain('Project boards, for');
  });

  it('lists Family only for someone who can open it, and says what a parent still lacks', () => {
    const parent = (familyMissing: string[]) =>
      [{ ...members[0], role: 'viewer', personRoles: ['guardian'], familyMissing }] as unknown as Member[];
    const open = renderToStaticMarkup(<MembersTable members={parent([])} showEmail={false} familyPortalOn />);
    expect(open).toMatch(/<td>Family<\/td>/);
    const missing = renderToStaticMarkup(
      <MembersTable members={parent(['sign-in', 'child'])} showEmail={false} familyPortalOn />,
    );
    expect(missing).toContain('<td>None<span');
    expect(missing).toContain('Family needs a family sign-in, a child in their household');
    const off = renderToStaticMarkup(<MembersTable members={parent([])} showEmail={false} />);
    expect(off).toContain('<td>None</td>');
    expect(off).not.toContain('Family');
  });

  describe('team access validity', () => {
    const daysFromNow = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
    const row = (expiresAt: string | null) =>
      [
        {
          id: 'm-x',
          name: 'Ines Park',
          email: 'ines@example.com',
          role: 'staff',
          personRoles: [],
          personId: null,
          familyMissing: [],
          expiresAt,
        },
      ] as unknown as Member[];

    it('shows plain text, not a tag, with an Ended date for access that has ended', () => {
      const html = renderToStaticMarkup(<MembersTable members={row(daysFromNow(-1))} showEmail={false} />);
      expect(html).toContain('<th>Validity</th>');
      expect(html).toMatch(/<td>Ended [A-Z][a-z]{2} \d{1,2}, \d{4}<\/td>/);
      expect(html).not.toContain('>Expired<');
      expect(html).not.toContain('Expires');
    });

    it('shows Until with the date for access that has not ended, however far away', () => {
      for (const days of [5, 60]) {
        const html = renderToStaticMarkup(<MembersTable members={row(daysFromNow(days))} showEmail={false} />);
        expect(html).toMatch(/<td>Until [A-Z][a-z]{2} \d{1,2}, \d{4}<\/td>/);
        expect(html).not.toContain('Expires');
      }
    });

    it('shows Always on when there is no end date', () => {
      const html = renderToStaticMarkup(<MembersTable members={row(null)} showEmail={false} />);
      expect(html).toContain('<td>Always on</td>');
    });
  });

  describe('role and access mismatch', () => {
    const member = (role: string, personRoles: string[]) =>
      [
        {
          id: 'm-y',
          name: 'Ana Ruiz',
          email: 'ana@example.com',
          role,
          personRoles,
          personId: null,
          familyMissing: [],
          expiresAt: null,
        },
      ] as unknown as Member[];

    it('flags an Admin who only has Viewer access, naming the access the role calls for', () => {
      const html = renderToStaticMarkup(<MembersTable members={member('viewer', ['admin_staff'])} showEmail={false} />);
      expect(html).toContain('Role calls for Admin');
    });

    it('flags Admin access that the roles no longer call for, naming the access they do call for', () => {
      const html = renderToStaticMarkup(
        <MembersTable members={member('admin', ['instructor', 'guardian'])} showEmail={false} />,
      );
      expect(html).toContain('Roles call for Viewer');
    });

    it('shows no flag when the access already meets the role, for Staff access, or with no roles', () => {
      for (const [role, roles] of [
        ['admin', ['admin_staff']],
        ['owner', ['organizer']],
        ['staff', ['instructor']],
        ['admin', []],
        ['viewer', ['instructor', 'guardian']],
        ['viewer', []],
      ] as const) {
        const html = renderToStaticMarkup(<MembersTable members={member(role, [...roles])} showEmail={false} />);
        expect(html).not.toMatch(/Roles? calls? for/);
      }
    });
  });
});
