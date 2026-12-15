// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Group } from '@buxa/contracts';
import { UiProvider } from '@buxa/middleware/providers/providers';
import { ConfirmDialog } from '@/components/components';
import { AutoPlaceDialog } from '../AutoPlaceDialog';
import { PlanGroupCard } from '../PlanGroupCard';
import { ReviewNote } from '../ReviewNote';

vi.mock('@/actions/groups', () => ({
  suggestAutoPlacementAction: vi.fn(),
  applyAutoPlacementAction: vi.fn(),
}));

import { suggestAutoPlacementAction } from '@/actions/groups';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SESSION_ID = '11111111-1111-4111-8111-111111111111';

const juniors: Group = {
  id: 'g1',
  sessionId: SESSION_ID,
  name: 'Juniors',
  capacity: 10,
  ratioCampers: null,
  ageRange: null,
  campers: 5,
  staff: 0,
  lastRoomId: 'r1',
};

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

describe('PlanGroupCard', () => {
  it('shows the count before and after, the capacity, and the names going in', () => {
    const html = renderToStaticMarkup(
      <PlanGroupCard name="Juniors" before={5} after={8} capacity={10} names={['Ada', 'Eli', 'Kai', 'Noa']} />,
    );

    expect(html).toContain('Juniors');
    expect(html).toContain('5 → 8 of 10');
    expect(html).toContain('+4: Ada, Eli, Kai and 1 more');
    expect(html).toContain('Fits');
  });

  it('marks a group that would go over capacity', () => {
    const html = renderToStaticMarkup(
      <PlanGroupCard name="Full" before={5} after={11} capacity={10} names={['Ada']} />,
    );

    expect(html).toContain('Over');
  });
});

describe('ReviewNote', () => {
  it('names the person and the reason, under a Needs review tag', () => {
    const html = renderToStaticMarkup(
      <ReviewNote name="Rhea Halvorsen">
        She is younger than every group. Place her yourself with an override reason.
      </ReviewNote>,
    );

    expect(html).toContain('Needs review');
    expect(html).toContain('Rhea Halvorsen');
    expect(html).toContain('younger than every group');
  });
});

describe('the auto-place preview', () => {
  it('shows a card per group that gets campers, and a review note for each camper left out', async () => {
    vi.mocked(suggestAutoPlacementAction).mockResolvedValue({
      ok: true,
      rows: [
        {
          personId: 'p1',
          name: 'Ada Lovelace',
          ready: true,
          groupId: 'g1',
          groupName: 'Juniors',
          roomId: 'r1',
          roomName: 'Lake Cabin',
          message: '',
        },
        {
          personId: 'p2',
          name: 'Rhea Halvorsen',
          ready: false,
          groupId: null,
          groupName: null,
          roomId: null,
          roomName: null,
          message: 'She is younger than every group.',
        },
      ],
    } as never);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <UiProvider Dialog={ConfirmDialog}>
          <AutoPlaceDialog
            sessionId={SESSION_ID}
            campers={[
              { id: 'p1', name: 'Ada Lovelace' },
              { id: 'p2', name: 'Rhea Halvorsen' },
            ]}
            groups={[juniors]}
            onCancel={() => undefined}
            onDone={() => undefined}
          />
        </UiProvider>,
      );
      // Let the mocked suggestion promise settle inside act, so the preview is on screen before the assertions.
      await Promise.resolve();
    });
    mounted = { root, container };

    expect(document.body.textContent).toContain('Auto-place 1 camper');
    expect(document.body.textContent).toContain('5 → 6 of 10');
    expect(document.body.textContent).toContain('Needs review');
    expect(document.body.textContent).toContain('She is younger than every group.');
  });
});
