// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { makeBoard, makeMember, makeTask } from '@buxa/shared';
import { requirePresent } from '@buxa/domain';
import { fakeBoardApi } from '../../testing/fakeBoardApi';
import { StoreProvider, useStore } from '../store';
import { UiProvider } from '../UiProvider';

const NoDialog = () => null;

function withUi(children: React.ReactNode) {
  return <UiProvider Dialog={NoDialog}>{children}</UiProvider>;
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Api = ReturnType<typeof useStore>;
let api: Api | undefined;

function Probe() {
  api = useStore();

  return null;
}

const flush = () =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });

describe('StoreProvider and useStore', () => {
  let root: Root;
  beforeEach(() => {
    api = undefined;
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('loads the boards the server returned, with their tasks and members, and reports ready', async () => {
    const board = makeBoard({ id: 'b-1' });
    const api0 = fakeBoardApi({
      boards: [board],
      tasks: [makeTask({ id: 't-1', boardId: 'b-1' })],
      members: { 'b-1': [makeMember('p-ava', 'Ava Brooks', 'creator')] },
    });
    act(() => {
      root.render(
        withUi(
          <StoreProvider api={api0} meId="p-ava" campRole="staff">
            <Probe />
          </StoreProvider>,
        ),
      );
    });
    await flush();
    const view = requirePresent(api, 'api');
    expect(view.status).toBe('ready');
    expect(view.projects.map(p => p.id)).toEqual(['b-1']);
    expect(view.wsTasks.map(t => t.id)).toEqual(['t-1']);
    expect(view.members.map(m => m.userId)).toEqual(['p-ava']);
    expect(view.me?.id).toBe('p-ava');
    expect(view.myRole).toBe('member');
  });

  it('reports failed when the boards cannot be loaded', async () => {
    const api0 = fakeBoardApi();
    api0.loadBoards.mockResolvedValueOnce({ ok: false, reason: 'forbidden' });
    act(() => {
      root.render(
        withUi(
          <StoreProvider api={api0} meId="p-ava">
            <Probe />
          </StoreProvider>,
        ),
      );
    });
    await flush();
    expect(requirePresent(api, 'api').status).toBe('failed');
    expect(requirePresent(api, 'api').projects).toEqual([]);
  });

  it('is read-only for an archived camp, whatever the role, and writable for a live one', async () => {
    act(() => {
      root.render(
        withUi(
          <StoreProvider api={fakeBoardApi()} meId="p-ava" campRole="owner" archived>
            <Probe />
          </StoreProvider>,
        ),
      );
    });
    await flush();
    expect(requirePresent(api, 'api').readOnly).toBe(true);
    expect(requirePresent(api, 'api').myRole).toBe('owner');

    act(() => {
      root.render(
        withUi(
          <StoreProvider api={fakeBoardApi()} meId="p-ava" campRole="owner">
            <Probe />
          </StoreProvider>,
        ),
      );
    });
    await flush();
    expect(requirePresent(api, 'api').readOnly).toBe(false);
  });

  it('a viewer reads only', async () => {
    act(() => {
      root.render(
        withUi(
          <StoreProvider api={fakeBoardApi()} meId="p-ava" campRole="viewer">
            <Probe />
          </StoreProvider>,
        ),
      );
    });
    await flush();
    expect(requirePresent(api, 'api').readOnly).toBe(true);
  });

  it('refuses to be used outside its provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => {
      act(() => root.render(<Probe />));
    }).toThrow('StoreProvider missing');
  });
});
