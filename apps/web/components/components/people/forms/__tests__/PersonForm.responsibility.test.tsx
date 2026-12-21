// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { requirePresent } from '@buxa/domain';
import { idle } from '@buxa/shared';
import { PersonForm } from '@/components/components/people/forms';
import { UiProvider } from '@buxa/middleware/providers/UiProvider';
import { ConfirmDialog } from '@/components/components';
import { LEE, formHelpers } from './personFormFixtures';

const actions = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('@buxa/server/composers/people/createPersonAction', () => ({ createPersonAction: actions.create }));
vi.mock('@buxa/server/composers/people/updatePersonAction', () => ({
  updatePersonAction: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The Household section for an add: the household email sits inside it, a parent or guardian picks a responsibility, the New household
 * name shows only for a new household, and the first and last name are required before the action runs.
 */
describe('PersonForm (add): the Household section', () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => {
    actions.create.mockReset();
    actions.create.mockResolvedValue(idle);
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const renderAdd = (households = [LEE]) =>
    act(() => {
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <PersonForm mode="create" household={null} households={households} variant="dialog" formId="f" />
        </UiProvider>,
      );
    });
  const h = formHelpers(() => host);
  const click = (value: Parameters<typeof h.role>[0]) => act(() => h.role(value)?.click());
  const pick = (name: string, value: string) =>
    act(() => {
      const select = requirePresent(h.select(name), name);
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  const type = (name: string, value: string) =>
    act(() => {
      const input = requirePresent(h.input(name), name);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const submit = () => act(() => host.querySelector('form')?.requestSubmit());
  const errors = () => Array.from(host.querySelectorAll('.field-error')).map(p => p.textContent);

  it('puts the household email inside the Household section for a guardian', () => {
    renderAdd();
    click('guardian');
    const section = h.legend('Household')?.closest('fieldset');
    expect(section?.querySelector('input[name="email"]')).not.toBeNull();
  });

  it('shows the responsibility dropdown for a guardian, defaulting to a guardian who cannot collect', () => {
    renderAdd();
    click('guardian');
    expect(h.select('responsibility')?.value).toBe('guardian');
    expect(h.label('Responsibility for the child')).toBeDefined();
  });

  it('hides the responsibility dropdown for a camper', () => {
    renderAdd();
    click('camper');
    expect(h.select('responsibility')).toBeNull();
  });

  it('shows the New household name only when "Not an existing household" is chosen', () => {
    renderAdd();
    click('camper');
    // The default is "Not an existing household", so the name is asked for straight away.
    expect(h.input('newHouseholdName')).not.toBeNull();
    pick('householdId', LEE.id);
    expect(h.input('newHouseholdName')).toBeNull();
    pick('householdId', '');
    expect(h.input('newHouseholdName')).not.toBeNull();
  });

  it('always asks for the New household name when the camp has no households yet', () => {
    renderAdd([]);
    click('camper');
    expect(h.select('householdId')).toBeNull();
    expect(h.input('newHouseholdName')).not.toBeNull();
  });

  it('refuses a blank first name and a blank last name, with their own messages, and does not run the action', () => {
    renderAdd();
    click('participant');
    type('phone', '0400 000 000');
    submit();
    expect(errors()).toContain('Enter a first name.');
    expect(errors()).toContain('Enter a last name.');
    expect(actions.create).not.toHaveBeenCalled();
  });

  it('asks how they are related when the parent is not a guardian, since there is no Guardian label to default to', () => {
    renderAdd();
    click('guardian');
    expect(h.input('relationship')).toBeNull();
    pick('responsibility', 'not_guardian');
    expect(h.input('relationship')).not.toBeNull();
    pick('responsibility', 'guardian');
    expect(h.input('relationship')).toBeNull();
  });

  it('posts the responsibility the parent or guardian picked', async () => {
    renderAdd();
    click('guardian');
    type('givenName', 'Sam');
    type('familyName', 'Lee');
    type('phone', '0400 000 000');
    pick('responsibility', 'guardian_pickup');
    submit();
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(actions.create).toHaveBeenCalledTimes(1);
    const data = actions.create.mock.calls[0]?.[1] as FormData;
    expect(data.get('responsibility')).toBe('guardian_pickup');
  });

  it('lists Parent first, then Guardian with no pick-up, then Guardian who can collect', () => {
    renderAdd();
    click('guardian');
    const labels = Array.from(requirePresent(h.select('responsibility'), 'responsibility').options).map(
      o => o.textContent,
    );
    expect(labels).toEqual(['Parent, not a guardian', 'Guardian, no pick-up', 'Guardian, can collect the child']);
  });
});
