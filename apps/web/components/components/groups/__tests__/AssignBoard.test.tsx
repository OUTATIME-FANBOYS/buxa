// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Assignment, Group, Room } from '@buxa/contracts';
import { UiProvider } from '@buxa/middleware/providers/providers';
import { ConfirmDialog } from '@/components/components';
import { AssignBoard } from '../AssignBoard';

vi.mock('@/actions/groups', () => ({
  assignAction: vi.fn(),
  unassignAction: vi.fn(),
  applyAutoPlacementAction: vi.fn(),
  previewPlacementAction: vi.fn(() => Promise.resolve({ ok: true, fitGroupIds: [], canOverride: false, checks: null })),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const HAWKS = '22222222-2222-4222-8222-222222222222';
const LODGE = '33333333-3333-4333-8333-333333333333';
const OWEN = '44444444-4444-4444-8444-444444444444';
const ADA = '55555555-5555-4555-8555-555555555555';

const hawks: Group = {
  id: HAWKS,
  sessionId: SESSION_ID,
  name: 'Hawks',
  capacity: 4,
  ratioCampers: 4,
  ageRange: { minAge: 8, maxAge: 12 },
  campers: 2,
  staff: 0,
  lastRoomId: LODGE,
};
const lodge: Room = { id: LODGE, sessionId: SESSION_ID, name: 'Lodge 1', location: 'North', capacity: 6, campers: 2 };
const placement = (personId: string, personName: string): Assignment => ({
  id: `placement-${personId}`,
  sessionId: SESSION_ID,
  personId,
  personName,
  role: 'camper',
  groupId: HAWKS,
  roomId: LODGE,
  overrideReason: null,
});
const assignments = [placement(OWEN, 'Owen Adeyemi'), placement(ADA, 'Ada Lovelace')];

const board = (canManage: boolean) => (
  <UiProvider Dialog={ConfirmDialog}>
    <AssignBoard
      sessionId={SESSION_ID}
      canManage={canManage}
      groups={[hawks]}
      rooms={[lodge]}
      assignments={assignments}
      unplaced={[]}
      staff={[]}
    />
  </UiProvider>
);

let mounted: { root: Root; container: HTMLElement } | null = null;

afterEach(() => {
  if (mounted) {
    act(() => {
      mounted?.root.unmount();
    });
    mounted.container.remove();
    mounted = null;
  }
});

describe('the placement board', () => {
  it('puts each placed camper in their group column, with the room and the count', () => {
    const html = renderToStaticMarkup(board(true));

    expect(html).toContain('class="group-column"');
    expect(html).toContain('Hawks');
    expect(html).toContain('Lodge 1');
    expect(html).toContain('Ada Lovelace');
    expect(html).toContain('Owen Adeyemi');
    expect(html).toContain('2 of 4 places filled');
  });

  it('shows Unassign on each placed camper to someone who may change placements', () => {
    const html = renderToStaticMarkup(board(true));

    expect(html).toContain('aria-label="Unassign Ada Lovelace"');
    expect(html).toContain('aria-label="Unassign Owen Adeyemi"');
  });

  it('hides Unassign from a viewer', () => {
    const html = renderToStaticMarkup(board(false));

    expect(html).toContain('Ada Lovelace');
    expect(html).not.toContain('Unassign');
  });

  it('says where a camper can be dropped when a group is empty', () => {
    const empty = renderToStaticMarkup(
      <UiProvider Dialog={ConfirmDialog}>
        <AssignBoard
          sessionId={SESSION_ID}
          canManage={false}
          groups={[{ ...hawks, campers: 0 }]}
          rooms={[lodge]}
          assignments={[]}
          unplaced={[]}
          staff={[]}
        />
      </UiProvider>,
    );

    expect(empty).toContain('Drop campers here');
  });
});

describe('the placement board on screen', () => {
  it('mounts and shows the placed campers', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(board(true));
    });
    mounted = { root, container };

    expect(container.textContent).toContain('Ada Lovelace');
  });
});
