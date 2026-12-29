import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Member } from '@buxa/contracts';
import { MembersTable } from '@/components/components/camp';

// The role and expiry controls read the toast context; a test has no provider, so give them a no-op one.
vi.mock('@buxa/middleware/providers/UiProvider', () => ({ useUi: () => ({ toast: vi.fn() }) }));

const members = [
  {
    id: 'me',
    name: 'Test User',
    email: 'me@example.com',
    role: 'owner',
    personRoles: [],
    personId: null,
    familyMissing: [],
    expiresAt: null,
  },
  {
    id: 'ana',
    name: 'Ana Ruiz',
    email: 'ana@example.com',
    role: 'viewer',
    personRoles: [],
    personId: null,
    familyMissing: [],
    expiresAt: null,
  },
] as unknown as Member[];

describe('MembersTable in Manage access', () => {
  it('shows read-only role pills when Manage access is off', () => {
    const html = renderToStaticMarkup(<MembersTable members={members} showEmail={false} />);
    expect(html).toContain('Viewer');
    expect(html).not.toContain('Role for Ana');
    expect(html).toContain('<th>Validity</th>');
    expect(html).not.toContain('<th>Edit</th>');
  });

  it('turns each role into a dropdown, and adds Validity and Edit columns, when Manage access is on', () => {
    const html = renderToStaticMarkup(
      <MembersTable members={members} showEmail={false} manage={{ currentUserId: 'me' }} />,
    );
    expect(html).toContain('Role for Ana');
    expect(html).toContain('<th>Validity</th>');
    expect(html).toContain('<th>Edit</th>');
    expect(html).toContain('Access ends for Ana');
    // The pencil opens the edit panel for everyone but the reader.
    expect(html).toContain('Edit access for Ana');
    expect(html).not.toContain('Edit access for Test');
  });

  it('shows the reader\u2019s own role as text, with no menu, so nobody changes their own access', () => {
    const html = renderToStaticMarkup(
      <MembersTable members={members} showEmail={false} manage={{ currentUserId: 'me' }} />,
    );
    // The menu's label uses the first name only, as the rest of Team access does.
    expect(html).not.toContain('aria-label="Role for Test"');
    expect(html).toContain('Organizer');
  });
});
