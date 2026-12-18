import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Member } from '@buxa/contracts';
import { EditAccessBody } from '@/components/components/camp/EditAccessPanel';

// The role and expiry controls read the toast context; a test has no provider, so give them a no-op one.
vi.mock('@buxa/middleware/providers/UiProvider', () => ({ useUi: () => ({ toast: vi.fn() }) }));

const member = (overrides: Partial<Member>): Member =>
  ({
    id: 'ana',
    name: 'Ana Ruiz',
    email: 'ana@example.com',
    role: 'viewer',
    instructor: false,
    expiresAt: null,
    ...overrides,
  }) as unknown as Member;

describe('EditAccessBody', () => {
  it('shows who it is, the role, and what the role allows', () => {
    const html = renderToStaticMarkup(<EditAccessBody member={member({ role: 'admin' })} options={[]} />);
    expect(html).toContain('Ana Ruiz');
    expect(html).toContain('ana@example.com');
    expect(html).toContain('Role for Ana');
    expect(html).toContain('Rename the camp');
  });

  it('shows the sensitive data the role includes, and says it follows the role', () => {
    const admin = renderToStaticMarkup(<EditAccessBody member={member({ role: 'admin' })} options={[]} />);
    expect(admin).toContain('Child details');
    expect(admin).not.toContain('Not included');
    const viewer = renderToStaticMarkup(<EditAccessBody member={member({ role: 'viewer' })} options={[]} />);
    expect(viewer.match(/Not included/g)).toHaveLength(2);
    expect(viewer).toContain('This follows the Viewer role');
  });

  it('shows teaching options only when the reader may set them', () => {
    const none = renderToStaticMarkup(<EditAccessBody member={member({})} options={[]} />);
    expect(none).not.toContain('Teaching options');
    const some = renderToStaticMarkup(
      <EditAccessBody
        member={member({ instructor: true })}
        options={[{ option: 'instructor.check_in_out', label: 'Check-in and check-out', on: true }]}
      />,
    );
    expect(some).toContain('Teaching options');
    expect(some).toContain('Check-in and check-out');
  });

  it('offers Never, two presets and a date, and opens the date field when asked', () => {
    const closed = renderToStaticMarkup(<EditAccessBody member={member({})} options={[]} />);
    for (const label of ['Never', 'In 30 days', 'In 90 days', 'Pick a date']) {
      expect(closed).toContain(label);
    }
    expect(closed).not.toContain('Pick an end date for Ana');
    expect(closed).toContain('Ana keeps access until you change it.');
    const open = renderToStaticMarkup(<EditAccessBody member={member({})} options={[]} startWithDatePicker />);
    expect(open).toContain('Pick an end date for Ana');
  });

  it('says when access ends', () => {
    const html = renderToStaticMarkup(
      <EditAccessBody member={member({ expiresAt: '2027-02-28T00:00:00.000Z' })} options={[]} />,
    );
    expect(html).toContain('Ana will lose access on');
  });
});
