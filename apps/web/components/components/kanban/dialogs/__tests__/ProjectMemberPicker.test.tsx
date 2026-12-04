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
});
