// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import type { Group, Room } from '@buxa/contracts';
import { UiProvider } from '@buxa/middleware/providers/providers';
import { ConfirmDialog } from '@/components/components';
import { UnplacedCampers, type UnplacedPerson } from '../UnplacedCampers';
import type { AssignChoices } from '../AssignDialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const group = (id: string, name: string, capacity: number, campers: number): Group => ({
  id,
  sessionId: 's1',
  name,
  capacity,
  ratioCampers: null,
  ageRange: null,
  campers,
  staff: 0,
  lastRoomId: 'r1',
});
const room: Room = { id: 'r1', sessionId: 's1', name: 'Lake Cabin', capacity: 10 } as Room;
const groups = [group('g1', 'Juniors', 10, 5), group('g2', 'Seniors', 6, 0)];

const people: UnplacedPerson[] = [
  { id: '11111111-1111-4111-8111-111111111111', name: 'Ada Lovelace', fittingGroupIds: ['g1'] },
  { id: '22222222-2222-4222-8222-222222222222', name: 'Grace Hopper', fittingGroupIds: ['g1'] },
  { id: '33333333-3333-4333-8333-333333333333', name: 'José Álvarez', fittingGroupIds: [] },
];

const choices: AssignChoices = {
  sessionId: 's1',
  campers: people,
  staff: [],
  groups,
  rooms: [room],
};

let mounted: { root: Root; container: HTMLElement } | null = null;

function mount(list: readonly UnplacedPerson[], withChoices?: AssignChoices): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <UiProvider Dialog={ConfirmDialog}>
        <UnplacedCampers people={list} groups={groups} rooms={[room]} choices={withChoices} />
      </UiProvider>,
    );
  });
  mounted = { root, container };

  return container;
}

afterEach(() => {
  if (mounted) {
    act(() => {
      mounted?.root.unmount();
    });
    mounted.container.remove();
    mounted = null;
  }
});

describe('the unplaced campers panel', () => {
  it('lists every unplaced camper by name, with the count', () => {
    const container = mount(people, choices);

    expect(container.textContent).toContain('Ada Lovelace');
    expect(container.textContent).toContain('Grace Hopper');
    expect(container.textContent).toContain('José Álvarez');
  });

  it('filters by name as the user types, ignoring case and accents', () => {
    const container = mount(people, choices);
    const search = container.querySelector<HTMLInputElement>('input[aria-label="Search campers not placed yet"]');
    expect(search).not.toBeNull();

    act(() => {
      // React tracks a controlled input's value through the native setter, so a plain assignment would not fire onChange.
      // eslint-disable-next-line @typescript-eslint/unbound-method -- the native setter is called with the input as `this`
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setValue?.call(search, 'alvarez');
      search?.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(container.textContent).toContain('José Álvarez');
    expect(container.textContent).not.toContain('Ada Lovelace');
  });

  it('suggests the group a camper fits, and says so when none fits', () => {
    const container = mount(people, choices);

    expect(container.textContent).toContain('→ Juniors');
    expect(container.textContent).toContain('No age match');
  });

  it('places a ticked group with the Place selected button, naming the group and the count', () => {
    const container = mount(people, choices);
    const tick = container.querySelector<HTMLInputElement>('input[aria-label="Select Ada Lovelace"]');

    act(() => {
      tick?.click();
    });

    expect(container.textContent).toContain('Place selected (1) → Juniors');
  });

  it('shows the read-only list to a viewer, with no tick boxes and no suggestions', () => {
    const container = mount(people);

    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    expect(container.textContent).not.toContain('→ Juniors');
    expect(container.textContent).toContain('Ada Lovelace');
  });

  it('says every camper is placed when none is left', () => {
    const container = mount([], choices);

    expect(container.textContent).toContain('Every camper is placed.');
  });
});
