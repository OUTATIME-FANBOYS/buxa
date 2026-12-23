// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Person } from '@buxa/contracts';
import { requirePresent, settle } from '@buxa/domain';
import { UiProvider } from '@buxa/middleware/providers/UiProvider';
import { ConfirmDialog } from '@/components/components';
import { EditPersonButton } from '@/components/components/people/forms';

const mocks = vi.hoisted(() => ({
  offer: vi.fn(),
  changeRole: vi.fn(),
}));
vi.mock('@buxa/server/composers/people/loadPersonAction', () => ({ loadPersonAction: () => settle(() => PERSON) }));
vi.mock('@buxa/server/composers/people/loadHouseholdChoicesAction', () => ({
  loadHouseholdChoicesAction: () => Promise.resolve([]),
}));
vi.mock('@buxa/server/composers/people/updatePersonAction', () => ({
  updatePersonAction: () => settle(() => ({ status: 'success', message: 'Changes saved.' })),
}));
vi.mock('@buxa/server/composers/members/loadAccessSuggestionAction', () => ({
  loadAccessSuggestionAction: mocks.offer,
}));
vi.mock('@buxa/server/composers/camp/changeMemberRoleAction', () => ({ changeMemberRoleAction: mocks.changeRole }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = '22222222-2222-4222-8222-222222222222';
const PERSON = {
  id: ID,
  givenName: 'Ana',
  familyName: 'Ruiz',
  roles: ['admin_staff'],
  dateOfBirth: '1990-05-06',
  email: 'ana@example.test',
  phone: '0400 333 444',
  isMinor: false,
  memberships: [],
  households: [],
  archived: false,
  status: null,
  onSite: null,
} as unknown as Person;

const flush = () =>
  act(async () => {
    await new Promise(r => setTimeout(r, 0));
  });

describe('saving a person offers the access their roles call for', () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(async () => {
    mocks.offer.mockReset();
    mocks.changeRole.mockReset().mockResolvedValue({ status: 'success', message: 'Role changed.' });
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    act(() => {
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <EditPersonButton personId={ID} label="Edit" />
        </UiProvider>,
      );
    });
    act(() => requirePresent(host.querySelector('button'), 'the Edit button').click());
    await flush();
    await flush();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.innerHTML = '';
  });

  const buttonNamed = (text: string) =>
    Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(text));
  const save = async () => {
    act(() => requirePresent(buttonNamed('Save changes'), 'the Save button').click());
    await flush();
    await flush();
  };

  it('asks first, and changes the access only when the person confirms', async () => {
    mocks.offer.mockResolvedValue({
      direction: 'raise',
      userId: 'u-ana',
      name: 'Ana Ruiz',
      from: 'viewer',
      to: 'admin',
    });
    await save();
    expect(document.body.textContent).toContain("Set Ana's access to Admin as well?");
    expect(mocks.changeRole).not.toHaveBeenCalled();

    act(() => requirePresent(buttonNamed('Set access to Admin'), 'the confirm button').click());
    await flush();
    const form = mocks.changeRole.mock.calls[0]?.[1] as FormData;
    expect([form.get('userId'), form.get('role')]).toEqual(['u-ana', 'admin']);
  });

  it('changes nothing when they choose not to', async () => {
    mocks.offer.mockResolvedValue({
      direction: 'raise',
      userId: 'u-ana',
      name: 'Ana Ruiz',
      from: 'viewer',
      to: 'admin',
    });
    await save();
    act(() => requirePresent(buttonNamed('Cancel'), 'the cancel button').click());
    await flush();
    expect(mocks.changeRole).not.toHaveBeenCalled();
  });

  it('asks before lowering access the roles no longer call for, and lowers it only on confirm', async () => {
    mocks.offer.mockResolvedValue({
      direction: 'lower',
      userId: 'u-ana',
      name: 'Ana Ruiz',
      from: 'admin',
      to: 'viewer',
    });
    await save();
    expect(document.body.textContent).toContain("Lower Ana's access to Viewer?");
    expect(mocks.changeRole).not.toHaveBeenCalled();

    act(() => requirePresent(buttonNamed('Lower access to Viewer'), 'the confirm button').click());
    await flush();
    const form = mocks.changeRole.mock.calls[0]?.[1] as FormData;
    expect([form.get('userId'), form.get('role')]).toEqual(['u-ana', 'viewer']);
  });

  it('shows no prompt when there is nothing to offer', async () => {
    mocks.offer.mockResolvedValue(null);
    await save();
    expect(document.body.textContent).not.toContain('as well?');
    expect(mocks.changeRole).not.toHaveBeenCalled();
  });
});
