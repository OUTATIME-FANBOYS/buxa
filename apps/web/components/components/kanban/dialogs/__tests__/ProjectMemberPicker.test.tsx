// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  ProjectMemberPicker,
  avatarInitials,
  avatarTone,
  type PickerPerson,
} from '@/components/components/kanban/dialogs/ProjectMemberPicker';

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

  const render = (selectedIds: string[] = [], onChange: (ids: string[]) => void = () => undefined, roster = people) =>
    act(() =>
      root.render(<ProjectMemberPicker people={roster} creatorId="me" selectedIds={selectedIds} onChange={onChange} />),
    );
  const input = (): HTMLInputElement => {
    const field = document.querySelector<HTMLInputElement>('input[type="search"]');
    if (!field) {
      throw new Error('no search field');
    }

    return field;
  };
  const listbox = () => document.querySelector<HTMLElement>('[role="listbox"]');
  const options = () => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
  const optionNames = () => options().map(o => o.textContent ?? '');
  const optionFor = (name: string): HTMLElement => {
    const found = options().find(o => o.textContent === name);
    if (!found) {
      throw new Error(`no option ${name}`);
    }

    return found;
  };
  const focus = () => act(() => input().focus());
  const type = (value: string) => {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input(), value);
      input().dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const key = (name: string) =>
    act(() => {
      input().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    });
  const chipNames = () =>
    Array.from(document.querySelectorAll('[aria-label="Selected people"] li')).map(li => li.textContent ?? '');
  const chipAvatars = () =>
    Array.from(document.querySelectorAll('[aria-label="Selected people"] [data-avatar]')).map(a => a.textContent);
  const button = (label: string): HTMLButtonElement => {
    const found = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      b => b.textContent?.trim() === label,
    );
    if (!found) {
      throw new Error(`no button ${label}`);
    }

    return found;
  };

  it('shows the creator as a locked chip, never as a dropdown option', () => {
    render();
    focus();

    expect(optionNames()).toEqual(['Ana Lopez', 'Bo Chen']);
    expect(chipNames()).toHaveLength(1);
    expect(chipNames()[0]).toContain('Tanmay');
    expect(chipNames()[0]).toContain('Creator');
    expect(document.querySelector('[aria-label="Remove Tanmay"]')).toBeNull();
  });

  it('shows the creator name and the Creator label once, not twice', () => {
    render(['ana']);
    focus();

    expect(document.body.textContent?.split('Tanmay')).toHaveLength(2);
    expect(document.body.textContent?.split('Creator')).toHaveLength(2);
  });

  it('has no checkboxes: the search field is the only people control', () => {
    render(['ana']);
    focus();

    expect(document.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    expect(input().getAttribute('role')).toBe('combobox');
  });

  it('opens the dropdown on focus with the people not yet picked, A to Z', () => {
    render(['bo']);
    expect(listbox()).toBeNull();

    focus();
    expect(listbox()).not.toBeNull();
    expect(optionNames()).toEqual(['Ana Lopez']);
    expect(input().getAttribute('aria-expanded')).toBe('true');
  });

  it('typing filters the dropdown, case-insensitively, and fuzzy matches typos', () => {
    render();
    focus();
    type('LOPEZ');
    expect(optionNames()).toEqual(['Ana Lopez']);

    type('lopz');
    expect(optionNames()).toEqual(['Ana Lopez']);

    type('zzz');
    expect(optionNames()).toEqual([]);
    expect(document.body.textContent).toContain('No one matches');
  });

  it('Enter toggles the highlighted person and keeps the dropdown open', () => {
    const onChange = vi.fn();
    render([], onChange);
    focus();

    key('Enter');
    expect(onChange).toHaveBeenLastCalledWith(['ana']);
    expect(listbox()).not.toBeNull();
  });

  it('clicking an option toggles it, and picked people stay listed with a check', () => {
    const onChange = vi.fn();
    render([], onChange);
    focus();
    type('an');

    act(() => optionFor('Ana Lopez').click());
    expect(onChange).toHaveBeenLastCalledWith(['ana']);
    expect(listbox()).not.toBeNull();
  });

  it('marks a picked person in the dropdown with a check and aria-checked', () => {
    render(['ana']);
    focus();
    type('an');

    const ana = optionFor('Ana Lopez');
    expect(ana.getAttribute('aria-checked')).toBe('true');
    expect(ana.querySelector('svg')).not.toBeNull();
  });

  it('unpicks an already picked person when its option is chosen again', () => {
    const onChange = vi.fn();
    render(['ana', 'bo'], onChange);
    focus();
    type('an');

    act(() => optionFor('Ana Lopez').click());
    expect(onChange).toHaveBeenLastCalledWith(['bo']);
  });

  it('arrow keys move the highlight, which wraps, and the field keeps focus', () => {
    render();
    focus();

    expect(options()[0].getAttribute('aria-selected')).toBe('true');
    key('ArrowDown');
    expect(options()[1].getAttribute('aria-selected')).toBe('true');
    expect(options()[0].getAttribute('aria-selected')).toBe('false');
    expect(input().getAttribute('aria-activedescendant')).toBe(options()[1].id);

    key('ArrowDown');
    expect(options()[0].getAttribute('aria-selected')).toBe('true');
    key('ArrowUp');
    expect(options()[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(input());
  });

  it('Escape closes the dropdown and leaves the field focused', () => {
    render();
    focus();
    expect(listbox()).not.toBeNull();

    key('Escape');
    expect(listbox()).toBeNull();
    expect(input().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(input());
  });

  it('closes the dropdown when the field loses focus', () => {
    render();
    focus();
    act(() => input().blur());

    expect(listbox()).toBeNull();
  });

  it('caps the dropdown at eight rows and scrolls inside it', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, name: `Person ${String(i).padStart(2, '0')}` }));
    render([], () => undefined, [{ id: 'me', name: 'Tanmay' }, ...many]);
    focus();

    expect(options()).toHaveLength(12);
    expect(listbox()?.style.maxHeight).toBe('296px');
    expect(listbox()?.className).toContain('overflow-y-auto');
  });

  it('removing a chip unpicks that person; the creator chip has no remove button', () => {
    const onChange = vi.fn();
    render(['ana', 'bo'], onChange);

    expect(chipNames()).toHaveLength(3);
    expect(document.querySelector('[aria-label="Remove Tanmay"]')).toBeNull();
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Remove Ana Lopez"]')?.click());
    expect(onChange).toHaveBeenLastCalledWith(['bo']);
  });

  it('shows initials on every chip, the creator included', () => {
    render(['ana', 'bo']);

    expect(chipAvatars()).toEqual(['T', 'AL', 'BC']);
  });

  it('gives each person a fixed avatar tone from a hash of the id', () => {
    expect(avatarTone('ana')).toBe(avatarTone('ana'));
    expect(['accent', 'ok', 'warn', 'crit', 'agent']).toContain(avatarTone('bo'));
    expect(avatarInitials('Hannah Lindqvist')).toBe('HL');
    expect(avatarInitials('Tanmay')).toBe('T');
  });

  it('counts the creator as selected, so nothing picked reads 1 selected', () => {
    render();
    expect(document.body.textContent).toContain('1 selected');
    expect(chipNames()).toHaveLength(1);

    render(['ana']);
    expect(document.body.textContent).toContain('2 selected');
  });

  it('orders the search, the chips, the count and actions, then the invite section', () => {
    render(['ana']);

    const search = input();
    const chips = document.querySelector('[aria-label="Selected people"]');
    const count = Array.from(document.querySelectorAll('span')).find(s => s.textContent === '2 selected');
    const selectAll = button('Select all');
    const invite = document.querySelector('input[type="email"]');
    const follows = (a: Element | null, b: Element | null) =>
      Boolean(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    expect(follows(search, chips)).toBe(true);
    expect(follows(chips, count ?? null)).toBe(true);
    expect(follows(count ?? null, selectAll)).toBe(true);
    expect(follows(selectAll, invite)).toBe(true);
  });

  it('select all picks only the people the search matches', () => {
    const onChange = vi.fn();
    render(['bo'], onChange);
    focus();

    // "an" matches Ana Lopez, not Bo Chen; the already picked Bo keeps their pick.
    type('an');
    act(() => button('Select all').click());
    expect(onChange).toHaveBeenLastCalledWith(['bo', 'ana']);
  });

  it('select all with no search picks everyone but the creator', () => {
    const onChange = vi.fn();
    render([], onChange);

    act(() => button('Select all').click());
    expect(onChange).toHaveBeenLastCalledWith(['ana', 'bo']);
  });

  it('clear removes every pick and keeps the creator; it is disabled when nobody else is picked', () => {
    const onChange = vi.fn();
    render(['ana', 'bo'], onChange);

    act(() => button('Clear').click());
    expect(onChange).toHaveBeenLastCalledWith([]);

    render([]);
    expect(button('Clear').disabled).toBe(true);
  });

  it('shows the invite field and the send button as disabled, and sends nothing', () => {
    const onChange = vi.fn();
    render([], onChange);

    const email = document.querySelector<HTMLInputElement>('input[type="email"]');
    expect(email?.disabled).toBe(true);
    expect(document.body.textContent).toContain('Invite by email');
    expect(document.body.textContent).toContain('Inviting people from outside the camp is coming soon.');
    expect(button('Send invite').disabled).toBe(true);
    expect(button('Send invite').getAttribute('aria-disabled')).toBe('true');
    expect(onChange).not.toHaveBeenCalled();
  });
});
