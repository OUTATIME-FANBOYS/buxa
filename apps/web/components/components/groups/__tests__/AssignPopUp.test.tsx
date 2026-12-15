// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Group } from '@buxa/contracts';
import type { PlacementPreviewState } from '@buxa/shared';
import { UiProvider } from '@buxa/middleware/providers/providers';
import { ConfirmDialog } from '@/components/components';
import { AssignPopUp, type AssignChoices } from '../AssignDialog';

const preview = vi.hoisted(() => ({ action: vi.fn() }));
vi.mock('@/actions/groups', () => ({
  assignAction: vi.fn(),
  unassignAction: vi.fn(),
  previewPlacementAction: preview.action,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const ADA = '22222222-2222-4222-8222-222222222222';
const GRACE = '33333333-3333-4333-8333-333333333333';
const SAM = '66666666-6666-4666-8666-666666666666';
const HAWKS = '44444444-4444-4444-8444-444444444444';
const OWLS = '77777777-7777-4777-8777-777777777777';
const LODGE = '55555555-5555-4555-8555-555555555555';
const BARN = '88888888-8888-4888-8888-888888888888';

function group(over: Partial<Group> & Pick<Group, 'id' | 'name'>): Group {
  return {
    sessionId: SESSION_ID,
    capacity: 4,
    ratioCampers: null,
    ageRange: null,
    campers: 0,
    staff: 0,
    lastRoomId: null,
    ...over,
  };
}

const choices: AssignChoices = {
  sessionId: SESSION_ID,
  campers: [
    { id: ADA, name: 'Ada Lovelace' },
    { id: GRACE, name: 'Grace Hopper' },
  ],
  staff: [{ id: SAM, name: 'Sam Rivera' }],
  groups: [
    group({ id: HAWKS, name: 'Hawks', capacity: 4, campers: 3, lastRoomId: BARN }),
    group({ id: OWLS, name: 'Owls', capacity: 6, campers: 1 }),
  ],
  rooms: [
    { id: LODGE, sessionId: SESSION_ID, name: 'Lodge 1', location: 'North', capacity: 6, campers: 0 },
    { id: BARN, sessionId: SESSION_ID, name: 'Barn', location: 'South', capacity: 6, campers: 0 },
  ],
};

let mounted: { root: Root; container: HTMLElement } | null = null;

function mount(node: ReactElement): void {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<UiProvider Dialog={ConfirmDialog}>{node}</UiProvider>);
  });
  mounted = { root, container };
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

/** Lets the dry run answer and the dialog redraw. */
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

const answer = (state: PlacementPreviewState) => preview.action.mockResolvedValue(state);

beforeEach(() => {
  preview.action.mockReset();
  answer({ ok: true, fitGroupIds: [HAWKS, OWLS], canOverride: false, checks: null });
});

const popUp = (presetPersonId?: string) => (
  <AssignPopUp choices={choices} presetPersonId={presetPersonId} onCancel={() => undefined} onDone={() => undefined} />
);

const text = () => document.body.textContent ?? '';
const personPicker = () => document.body.querySelector<HTMLSelectElement>('select[data-field="person"]');
const chosenIds = () =>
  [...document.body.querySelectorAll<HTMLInputElement>('input[name="personId"]')].map(i => i.value);
const radio = (value: string) => document.body.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`);
const roomSelect = () => document.body.querySelector<HTMLSelectElement>('select[name="roomId"]');

function requireRoomSelect(): HTMLSelectElement {
  const found = roomSelect();
  if (!found) {
    throw new Error('no room select');
  }

  return found;
}
/** The footer's Place button, which submits the form by its id (the dialog's close button is also a submit button). */
const submit = () => document.body.querySelector<HTMLButtonElement>('button[form="place-form"]');

/** Chooses an option in a native select the way a user does: the value changes and the change event fires. */
function choose(element: HTMLSelectElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set; // eslint-disable-line @typescript-eslint/unbound-method -- the native setter bypasses React's value tracker, so the change event reaches React
    setter?.call(element, value);
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

async function addPerson(id: string): Promise<void> {
  const picker = personPicker();
  if (!picker) {
    throw new Error('no person picker');
  }
  choose(picker, id);
  await settle();
}

describe('the Place dialog', () => {
  it('titles itself with how many campers are chosen', async () => {
    mount(popUp());
    await addPerson(ADA);
    await addPerson(GRACE);

    expect(text()).toContain('Place 2 campers');
  });

  it('has no role field: the role comes from the person record', () => {
    mount(popUp());

    expect(document.body.querySelector('select[name="role"]')).toBeNull();
    expect(text()).not.toContain('Role');
  });

  it('lists campers and staff under their own headings in one picker', () => {
    mount(popUp());

    const headings = [...document.body.querySelectorAll('optgroup')].map(g => g.label);
    expect(headings).toEqual(['Campers', 'Staff']);
    expect(personPicker()?.querySelector('optgroup[label="Staff"] option')?.textContent).toBe('Sam Rivera');
  });

  it('chooses people as tags, and posts each one as a personId', async () => {
    mount(popUp());
    await addPerson(ADA);
    await addPerson(SAM);

    expect(chosenIds()).toEqual([ADA, SAM]);
  });

  it('offers only the groups whose ages fit the campers chosen, and tags the suggested one Best fit', async () => {
    answer({ ok: true, fitGroupIds: [OWLS], canOverride: false, checks: null });
    mount(popUp());
    await addPerson(ADA);

    expect(radio(HAWKS)).toBeNull();
    expect(radio(OWLS)).not.toBeNull();
    expect(text()).toContain('Best fit');
  });

  it('shows each group as how full it is, in a neutral tag', async () => {
    mount(popUp());
    await addPerson(ADA);

    expect(text()).toContain('3 of 4');
    expect(text()).toContain('1 of 6');
  });

  it('starts the room at the room the group last used', async () => {
    mount(popUp());
    await addPerson(ADA);

    act(() => {
      radio(HAWKS)?.click();
    });
    await settle();

    expect(roomSelect()?.value).toBe(BARN);
  });

  it('keeps the submit button off until a group and a room are chosen', async () => {
    mount(popUp());
    await addPerson(ADA);

    expect(submit()?.disabled).toBe(true);
    act(() => {
      radio(OWLS)?.click();
    });
    await settle();
    choose(requireRoomSelect(), LODGE);
    await settle();

    expect(submit()?.disabled).toBe(false);
  });

  it('offers a Set up groups link, and no dead-end copy, when there are no groups', () => {
    mount(<AssignPopUp choices={{ ...choices, groups: [] }} onCancel={() => undefined} onDone={() => undefined} />);

    const link = [...document.body.querySelectorAll('a')].find(a => a.textContent?.includes('Set up groups'));
    expect(link?.getAttribute('href')).toContain(`/sessions/${SESSION_ID}/groups`);
    expect(text()).not.toContain('Create a group first');
    expect(text()).not.toContain('No groups yet');
  });
});

describe('the checks under the fields', () => {
  it('shows a green tick for a check nobody fails, and the failing person with the rule', async () => {
    answer({
      ok: true,
      fitGroupIds: [HAWKS, OWLS],
      canOverride: false,
      checks: [
        { personId: ADA, name: 'Ada Lovelace', kind: 'ok', message: '' },
        {
          personId: GRACE,
          name: 'Grace Hopper',
          kind: 'age',
          message: 'This group is for ages 8 to 12. The camper is 6 on the first day of the session.',
        },
      ],
    });
    mount(popUp());
    await addPerson(ADA);
    await addPerson(GRACE);
    act(() => {
      radio(OWLS)?.click();
    });
    await settle();

    expect(text()).toContain('Space in the group');
    expect(text()).toContain('Grace Hopper (This group is for ages 8 to 12.');
    expect(document.body.querySelector('.lucide-check')).not.toBeNull();
  });

  it('shows a staff ratio at its limit as an amber tag', async () => {
    answer({
      ok: true,
      fitGroupIds: [HAWKS, OWLS],
      canOverride: false,
      checks: [{ personId: ADA, name: 'Ada Lovelace', kind: 'ratio', message: 'over' }],
    });
    mount(popUp());
    await addPerson(ADA);
    act(() => {
      radio(OWLS)?.click();
    });
    await settle();

    const tag = [...document.body.querySelectorAll('.pill')].find(p => p.textContent === 'At the limit');
    expect(tag?.className).toContain('tone-warn');
  });
});

describe('the override reason', () => {
  const ratioChecks: PlacementPreviewState = {
    ok: true,
    fitGroupIds: [HAWKS, OWLS],
    canOverride: true,
    checks: [{ personId: ADA, name: 'Ada Lovelace', kind: 'ratio', message: 'over' }],
  };

  it('is shown to an admin or owner when a ratio refusal is in the checks, and is required', async () => {
    answer(ratioChecks);
    mount(popUp());
    await addPerson(ADA);
    act(() => {
      radio(OWLS)?.click();
    });
    await settle();

    const textarea = document.body.querySelector<HTMLTextAreaElement>('textarea[name="overrideReason"]');
    expect(textarea?.required).toBe(true);
    expect(submit()?.disabled).toBe(true);
  });

  it('is not shown to anyone else, who see the refusal and nothing to override', async () => {
    answer({ ...ratioChecks, canOverride: false });
    mount(popUp());
    await addPerson(ADA);
    act(() => {
      radio(OWLS)?.click();
    });
    await settle();

    expect(document.body.querySelector('textarea[name="overrideReason"]')).toBeNull();
    expect(text()).toContain('At the limit');
  });

  it('is not shown when no ratio refusal is in the checks', async () => {
    answer({ ...ratioChecks, checks: [{ personId: ADA, name: 'Ada Lovelace', kind: 'ok', message: '' }] });
    mount(popUp());
    await addPerson(ADA);
    act(() => {
      radio(OWLS)?.click();
    });
    await settle();

    expect(document.body.querySelector('textarea[name="overrideReason"]')).toBeNull();
  });
});

describe('the dry run', () => {
  it('asks the server for the checks once a group and room are chosen', async () => {
    mount(popUp(ADA));
    await settle();
    act(() => {
      radio(OWLS)?.click();
    });
    await settle();
    choose(requireRoomSelect(), LODGE);
    await settle();

    expect(preview.action).toHaveBeenLastCalledWith({
      sessionId: SESSION_ID,
      personIds: [ADA],
      groupId: OWLS,
      roomId: LODGE,
    });
  });

  it('shows a refusal from the dry run instead of the checks', async () => {
    answer({ ok: false, message: 'That session no longer exists.' });
    mount(popUp(ADA));
    await settle();

    expect(text()).toContain('That session no longer exists.');
  });
});
