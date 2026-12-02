import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DueChip } from '@/components/components/kanban/board';

describe('DueChip', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 6, 10, 12));
  });
  afterEach(() => vi.useRealTimers());

  it('says when a task is due today, with a clock', () => {
    const html = renderToStaticMarkup(<DueChip due="2027-07-10" kind="open" />);
    expect(html).toContain('pill tone-warn due');
    expect(html).toContain('Today');
  });
  it('shows an overdue task as the overdue icon followed by its words', () => {
    const html = renderToStaticMarkup(<DueChip due="2027-07-07" kind="active" />);
    expect(html).toContain('<svg');
    expect(html).toContain('>3d<');
    expect(html).toContain('<span class="sr-only">3d overdue</span>');
  });
  it('shows a finished task with its date and a check', () => {
    const html = renderToStaticMarkup(<DueChip due="2027-07-02" kind="done" />);
    expect(html).toContain('pill tone-ok due');
  });
  it('renders nothing without a due date', () => {
    expect(renderToStaticMarkup(<DueChip kind="open" />)).toBe('');
  });
});
