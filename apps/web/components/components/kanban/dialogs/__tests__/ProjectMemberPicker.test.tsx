// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ProjectMemberPicker, type PickerPerson } from '@/components/components/kanban/dialogs/ProjectMemberPicker';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const people: PickerPerson[] = [
  { id: 'me', name: 'Tanmay' },
  { id: 'ana', name: 'Ana Lopez' },
  { id: 'bo', name: 'Bo Chen' },
];

describe('ProjectMemberPicker', () => {
  let root: Root;
  beforeEach(() => {
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  const boxes = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  const boxFor = (label: string): HTMLInputElement => {
    const box = boxes().find(b => b.closest('label')?.textContent?.includes(label));
    if (!box) {
      throw new Error(`no checkbox for ${label}`);
    }

    return box;
  };
  const listNames = () => boxes().map(b => b.closest('label')?.textContent ?? '');
  const search = (value: string) => {
    const input = document.querySelector<HTMLInputElement>('input[type="search"]');
    if (!input) {
      throw new Error('no search field');
    }
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const chipNames = () =>
    Array.from(document.querySelectorAll('[aria-label="Selected people"] li')).map(li => li.textContent ?? '');
  const button = (label: string): HTMLButtonElement => {
    const found = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      b => b.textContent?.trim() === label,
    );
    if (!found) {
      throw new Error(`no button ${label}`);
    }

    return found;
  };

  it('keeps the creator out of the list and shows them as a locked chip', () => {
    act(() =>
      root.render(<ProjectMemberPicker people={people} creatorId="me" selectedIds={[]} onChange={() => undefined} />),
    );

    expect(boxes()).toHaveLength(2);
    expect(listNames()).toEqual(['Ana Lopez', 'Bo Chen']);
    expect(chipNames()).toHaveLength(1);
    expect(chipNames()[0]).toContain('Tanmay');
    expect(chipNames()[0]).toContain('Creator');
    expect(document.querySelector('[aria-label="Remove Tanmay"]')).toBeNull();
  });

  it('shows the creator name and the Creator label once, not twice', () => {
    act(() =>
      root.render(
        <ProjectMemberPicker people={people} creatorId="me" selectedIds={['ana']} onChange={() => undefined} />,
      ),
    );

    expect(document.body.textContent?.split('Tanmay')).toHaveLength(2);
    expect(document.body.textContent?.split('Creator')).toHaveLength(2);
  });

  it('reports each person picked and each person taken off', () => {
    const onChange = vi.fn();
    act(() => root.render(<ProjectMemberPicker people={people} creatorId="me" selectedIds={[]} onChange={onChange} />));

    act(() => boxFor('Bo Chen').click());
    expect(onChange).toHaveBeenLastCalledWith(['bo']);
  });

  it('removes a person who was picked', () => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <ProjectMemberPicker people={people} creatorId="me" selectedIds={['ana', 'bo']} onChange={onChange} />,
      ),
    );

    act(() => boxFor('Ana Lopez').click());
    expect(onChange).toHaveBeenLastCalledWith(['bo']);
  });

  it('never lets the creator be taken off, even when the list says they are picked', () => {
    const onChange = vi.fn();
    act(() =>
      root.render(<ProjectMemberPicker people={people} creatorId="me" selectedIds={['me']} onChange={onChange} />),
    );

    expect(boxes().some(b => b.closest('label')?.textContent?.includes('Tanmay'))).toBe(false);
    expect(document.querySelector('[aria-label="Remove Tanmay"]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows the creator as a locked chip with a You name when they are not among the people given', () => {
    act(() =>
      root.render(
        <ProjectMemberPicker
          people={[{ id: 'ana', name: 'Ana Lopez' }]}
          creatorId="me"
          selectedIds={[]}
          onChange={() => undefined}
        />,
      ),
    );

    expect(boxes()).toHaveLength(1);
    expect(chipNames()[0]).toContain('You');
  });

  it('filters the list by name, case-insensitively, and says so when nobody matches', () => {
    act(() =>
      root.render(<ProjectMemberPicker people={people} creatorId="me" selectedIds={[]} onChange={() => undefined} />),
    );

    search('LOPEZ');
    expect(listNames()).toEqual(['Ana Lopez']);
    expect(document.body.textContent).not.toContain('No one matches');

    search('zzz');
    expect(boxes()).toHaveLength(0);
    expect(document.body.textContent).toContain('No one matches');
  });

  it('shows chips for the creator and the people picked, and removing a chip unchecks that person', () => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <ProjectMemberPicker people={people} creatorId="me" selectedIds={['ana', 'bo']} onChange={onChange} />,
      ),
    );

    expect(chipNames()).toHaveLength(3);
    expect(chipNames()[0]).toContain('Tanmay');
    expect(document.querySelector('[aria-label="Remove Ana Lopez"]')).not.toBeNull();

    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Remove Ana Lopez"]')?.click());
    expect(onChange).toHaveBeenLastCalledWith(['bo']);
  });

  it('counts the creator as selected, so nothing picked reads 1 selected', () => {
    act(() =>
      root.render(<ProjectMemberPicker people={people} creatorId="me" selectedIds={[]} onChange={() => undefined} />),
    );

    expect(document.body.textContent).toContain('1 selected');
    expect(chipNames()).toHaveLength(1);
  });

  it('orders the search, the chips, the count and actions, the list, then the invite section', () => {
    act(() =>
      root.render(
        <ProjectMemberPicker people={people} creatorId="me" selectedIds={['ana']} onChange={() => undefined} />,
      ),
    );

    const search = document.querySelector('input[type="search"]');
    const chips = document.querySelector('[aria-label="Selected people"]');
    const count = Array.from(document.querySelectorAll('span')).find(s => s.textContent === '2 selected');
    const selectAll = button('Select all');
    const list = document.querySelector('ul.stack');
    const invite = document.querySelector('input[type="email"]');
    const follows = (a: Element | null, b: Element | null) =>
      Boolean(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    expect(follows(search, chips)).toBe(true);
    expect(follows(chips, count ?? null)).toBe(true);
    expect(follows(count ?? null, selectAll)).toBe(true);
    expect(follows(selectAll, list)).toBe(true);
    expect(follows(list, invite)).toBe(true);
  });

  it('lists picked people first, then the rest, each A to Z, and a deselected person moves down', () => {
    const onChange = vi.fn();
    const roster: PickerPerson[] = [...people, { id: 'dev', name: 'Dev Patel' }];
    act(() =>
      root.render(
        <ProjectMemberPicker people={roster} creatorId="me" selectedIds={['dev', 'bo']} onChange={onChange} />,
      ),
    );
    expect(listNames()).toEqual(['Bo Chen', 'Dev Patel', 'Ana Lopez']);

    act(() =>
      root.render(<ProjectMemberPicker people={roster} creatorId="me" selectedIds={['dev']} onChange={onChange} />),
    );
    expect(listNames()).toEqual(['Dev Patel', 'Ana Lopez', 'Bo Chen']);
  });

  it('select all picks only the people the search shows, not the hidden ones', () => {
    const onChange = vi.fn();
    act(() => root.render(<ProjectMemberPicker people={people} creatorId="me" selectedIds={[]} onChange={onChange} />));

    // "an" matches Ana Lopez but not Bo Chen (the creator is not in the list).
    search('an');
    act(() => button('Select all').click());
    expect(onChange).toHaveBeenLastCalledWith(['ana']);
  });

  it('clear removes every pick and keeps the creator', () => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <ProjectMemberPicker people={people} creatorId="me" selectedIds={['ana', 'bo']} onChange={onChange} />,
      ),
    );

    act(() => button('Clear').click());
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('shows the invite field and the send button as disabled, and sends nothing', () => {
    const onChange = vi.fn();
    act(() => root.render(<ProjectMemberPicker people={people} creatorId="me" selectedIds={[]} onChange={onChange} />));

    const email = document.querySelector<HTMLInputElement>('input[type="email"]');
    expect(email?.disabled).toBe(true);
    expect(document.body.textContent).toContain('Invite by email');
    expect(document.body.textContent).toContain('Inviting people from outside the camp is coming soon.');
    expect(button('Send invite').disabled).toBe(true);
    expect(button('Send invite').getAttribute('aria-disabled')).toBe('true');
    expect(onChange).not.toHaveBeenCalled();
  });
});
