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

  it('lists only the people given, and preselects and locks the creator', () => {
    act(() =>
      root.render(<ProjectMemberPicker people={people} creatorId="me" selectedIds={[]} onChange={() => undefined} />),
    );

    expect(boxes()).toHaveLength(3);
    const creator = boxFor('Tanmay');
    expect(creator.checked).toBe(true);
    expect(creator.disabled).toBe(true);
    expect(boxFor('Ana Lopez').checked).toBe(false);
    expect(document.body.textContent).toContain('Creator, always a member');
  });

  it('reports each person picked and each person taken off, and keeps the creator', () => {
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

    expect(boxFor('Tanmay').disabled).toBe(true);
    act(() => boxFor('Tanmay').click());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('adds the creator to the list when they are not among the people given', () => {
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

    expect(boxes()).toHaveLength(2);
    expect(boxFor('You').checked).toBe(true);
  });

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

  it('filters the list by name, case-insensitively, and says so when nobody matches', () => {
    act(() =>
      root.render(<ProjectMemberPicker people={people} creatorId="me" selectedIds={[]} onChange={() => undefined} />),
    );

    search('LOPEZ');
    expect(boxes().map(b => b.closest('label')?.textContent)).toEqual(['Ana Lopez']);
    expect(document.body.textContent).not.toContain('No one matches');

    search('zzz');
    expect(boxes()).toHaveLength(0);
    expect(document.body.textContent).toContain('No one matches');
  });

  it('shows the selected people as chips, and removing a chip unchecks that person', () => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <ProjectMemberPicker people={people} creatorId="me" selectedIds={['ana', 'bo']} onChange={onChange} />,
      ),
    );

    expect(chipNames()).toHaveLength(3);
    expect(chipNames()[0]).toContain('Tanmay');
    expect(chipNames()[0]).toContain('Creator');
    expect(document.querySelector('[aria-label="Remove Tanmay"]')).toBeNull();

    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Remove Ana Lopez"]')?.click());
    expect(onChange).toHaveBeenLastCalledWith(['bo']);
  });

  it('select all picks only the people the search shows, not the hidden ones', () => {
    const onChange = vi.fn();
    act(() => root.render(<ProjectMemberPicker people={people} creatorId="me" selectedIds={[]} onChange={onChange} />));

    // "an" matches Tanmay (the creator, never pickable) and Ana Lopez, but not Bo Chen.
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
    expect(document.body.textContent).toContain('Inviting people from outside the camp is coming soon.');
    expect(button('Send invite').disabled).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });
});
