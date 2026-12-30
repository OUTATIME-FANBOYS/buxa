import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/actions/attendance', () => ({ markClassAttendance: vi.fn() }));

const { ClassRegister } = await import('../ClassRegister');

const rows = [
  { personId: 'p1', name: 'Ana Test', status: null, notCheckedIn: false },
  { personId: 'p2', name: 'Ben Test', status: 'excused' as const, notCheckedIn: true },
];

describe('ClassRegister', () => {
  it('offers Mark all present and the three marks, and hints who is not checked in', () => {
    const html = renderToStaticMarkup(<ClassRegister meetingId="m1" rows={rows} editable />);
    expect(html).toContain('Mark all present');
    expect(html).toContain('aria-label="Attendance for Ana Test"');
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html.match(/Not checked in at the gate/g)).toHaveLength(1);
    expect(html).toContain('1 unmarked');
  });

  it('shows marks with no controls when it cannot be changed', () => {
    const html = renderToStaticMarkup(<ClassRegister meetingId="m1" rows={rows} editable={false} />);
    expect(html).not.toContain('<button');
    expect(html).toContain('Not marked');
    expect(html).toContain('This register cannot be changed now.');
  });
});
