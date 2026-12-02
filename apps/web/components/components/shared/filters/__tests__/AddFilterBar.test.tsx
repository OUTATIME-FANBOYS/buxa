// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AddFilterBar } from '../AddFilterBar';
import type { FilterKind, FilterValues } from '../filterState';

const replace = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const kinds: FilterKind[] = [
  {
    type: 'choice',
    param: 'personId',
    label: 'Person',
    options: () => [
      { value: 'p-1', label: 'Ada Lee' },
      { value: 'p-2', label: 'Ben Ito' },
    ],
  },
  {
    type: 'choice',
    param: 'method',
    label: 'Method',
    options: () => [
      { value: 'qr', label: 'Badge' },
      { value: 'manual', label: 'Manual' },
    ],
  },
  { type: 'range', label: 'Date range', fromParam: 'from', toParam: 'to' },
];

const blank: FilterValues = { personId: '', method: '', from: '', to: '' };

describe('AddFilterBar', () => {
  let root: Root;
  let host: HTMLDivElement;
  const render = (values: FilterValues) =>
    act(() => root.render(<AddFilterBar action="/camp/attendance" kinds={kinds} values={values} />));
  const button = (label: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.trim() === label);
  const click = (el: HTMLElement | undefined) => {
    if (!el) {
      throw new Error('the control is not on screen');
    }
    act(() => el.click());
  };

  beforeEach(() => {
    replace.mockReset();
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('adds a filter: Add filter, then the kind, then a value, replaces the address with it', () => {
    render(blank);
    click(button('Add filter'));
    click(button('Person'));
    click(
      Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')).find(
        b => b.textContent === 'Ben Ito',
      ),
    );

    expect(replace).toHaveBeenCalledWith('/camp/attendance?personId=p-2', { scroll: false });
  });

  it('removes a chip, and the address drops that filter and keeps the others', () => {
    render({ ...blank, personId: 'p-1', method: 'qr' });
    const remove = document.querySelector<HTMLButtonElement>('button[aria-label="Remove the Person filter: Ada Lee"]');
    click(remove ?? undefined);

    expect(replace).toHaveBeenCalledWith('/camp/attendance?method=qr', { scroll: false });
  });

  it('restores the chips from the address on the next render, as after a refresh or back', () => {
    render({ ...blank, personId: 'p-1' });
    click(
      document.querySelector<HTMLButtonElement>('button[aria-label="Remove the Person filter: Ada Lee"]') ?? undefined,
    );
    render(blank);
    expect(document.querySelector('.filter-chip')).toBeNull();

    render({ ...blank, personId: 'p-1' });
    expect(document.querySelector('.filter-chip-value')?.textContent).toBe('Ada Lee');
  });

  it('"All" clears a kind: its value is checked when applied, and All removes the filter', () => {
    render({ ...blank, method: 'qr' });
    click(button('Add filter'));
    click(button('Method'));
    const all = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')).find(
      b => b.textContent === 'All',
    );
    expect(all?.getAttribute('aria-checked')).toBe('false');
    click(all);

    expect(replace).toHaveBeenCalledWith('/camp/attendance', { scroll: false });
  });

  it('a date range is one chip with both ends, and removing it clears both', () => {
    render({ ...blank, from: '2027-07-01', to: '2027-07-03' });
    expect(document.querySelector('.filter-chip-value')?.textContent).toBe('2027-07-01 to 2027-07-03');

    click(document.querySelector<HTMLButtonElement>('button[aria-label^="Remove the Date range filter"]') ?? undefined);
    expect(replace).toHaveBeenCalledWith('/camp/attendance', { scroll: false });
  });
});
