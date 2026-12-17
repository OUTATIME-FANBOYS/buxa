// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegistrationSeries } from '@buxa/contracts';
import type { CamperRecord } from '@buxa/shared';
import { previewPlacementAction, submitRegistrationAction } from '@/actions/registration';
import { RegisterForm, type RegisterSession } from '../RegisterForm';
import { camper } from './camperFixture';

vi.mock('@/actions/registration', () => ({
  submitRegistrationAction: vi.fn(),
  previewPlacementAction: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAYS = ['2026-07-06', '2026-07-07', '2026-07-08', '2026-07-09', '2026-07-10'] as const;
const SERIES: RegistrationSeries = {
  id: 'ser-1',
  sessionId: 's-1',
  sessionName: 'Art',
  name: 'Pottery',
  ageRange: { minAge: 6, maxAge: 12 },
  capacity: 10,
  location: 'Hall',
  weekdays: [1, 2, 3, 4, 5],
  startTime: '09:00',
  endTime: '11:00',
  firstDay: DAYS[0],
  lastDay: DAYS[4],
  startsLocal: '2026-07-06T09:00',
  endsLocal: '2026-07-10T11:00',
  occurrenceCount: 5,
  activeOccurrenceCount: 5,
  anchorClassId: 'cls-1',
  instructorIds: [],
  instructors: [],
  seatsTaken: 0,
  waitlisted: 0,
  occurrences: DAYS.map(day => ({ startsAt: `${day}T09:00:00Z`, endsAt: `${day}T11:00:00Z` })),
};

const CAMPERS: CamperRecord[] = [camper('c-ada', 'Ada', 'Lovelace')];

describe('RegisterForm: the session price', () => {
  let root: Root;
  let host: HTMLDivElement;

  const renderWith = (sessions: readonly RegisterSession[]) => {
    act(() => {
      root.render(
        <RegisterForm
          formId="form-1"
          sessions={sessions}
          campers={CAMPERS}
          timeZone="UTC"
          clockFormat="24h"
          fields={[]}
        />,
      );
    });
  };

  const chooseAda = () => {
    const search = host.querySelector<HTMLInputElement>('input[aria-label="Search children"]');
    if (!search) {
      throw new Error('no search box');
    }
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, 'Ada Lovelace');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const result = Array.from(
      host.querySelectorAll<HTMLButtonElement>('ul[aria-label="Matching children"] button'),
    ).find(b => b.textContent === 'Ada Lovelace');
    if (!result) {
      throw new Error('no result for Ada Lovelace');
    }
    act(() => result.click());
  };

  const formEntries = () => {
    const form = host.querySelector('form');
    if (!form) {
      throw new Error('no form');
    }

    return Array.from(new FormData(form).entries());
  };
  const sessionTermsText = () => host.querySelector('fieldset')?.textContent ?? '';

  beforeEach(() => {
    vi.mocked(submitRegistrationAction).mockReset();
    vi.mocked(previewPlacementAction).mockReset();
    vi.mocked(previewPlacementAction).mockResolvedValue({ ok: true, lines: [] });
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('shows the price stored for the session, formatted in its currency', () => {
    renderWith([{ id: 's-1', name: 'Art', series: [SERIES], priceMinor: 45000, priceCurrency: 'USD' }]);
    chooseAda();

    expect(sessionTermsText()).toContain('$450.00 per child');
  });

  it('shows the stored price of each session, not another session', () => {
    renderWith([
      { id: 's-1', name: 'Art', series: [SERIES], priceMinor: 45000, priceCurrency: 'USD' },
      {
        id: 's-2',
        name: 'Swimming',
        series: [{ ...SERIES, id: 'ser-2', sessionId: 's-2', sessionName: 'Swimming', anchorClassId: 'cls-2' }],
        priceMinor: 12000,
        priceCurrency: 'USD',
      },
    ]);
    chooseAda();

    const fieldsets = Array.from(host.querySelectorAll('fieldset'));
    const groups = fieldsets[0]?.querySelectorAll('.check-group') ?? [];
    expect(groups[0]?.textContent).toContain('$450.00 per child');
    expect(groups[1]?.textContent).toContain('$120.00 per child');
  });

  it('shows no price line for a session without a price, not a zero', () => {
    renderWith([{ id: 's-1', name: 'Art', series: [SERIES], priceMinor: null, priceCurrency: null }]);
    chooseAda();

    expect(sessionTermsText()).not.toContain('per child');
    expect(sessionTermsText()).not.toContain('$0');
  });

  it('shows no price line when the session has no price fields at all', () => {
    renderWith([{ id: 's-1', name: 'Art', series: [SERIES] }]);
    chooseAda();

    expect(sessionTermsText()).not.toContain('per child');
  });

  it('does not change the registration the family submits: the same entries with or without a price', () => {
    renderWith([{ id: 's-1', name: 'Art', series: [SERIES], priceMinor: 45000, priceCurrency: 'USD' }]);
    chooseAda();
    const withPrice = formEntries();
    act(() => root.unmount());
    host.remove();

    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    renderWith([{ id: 's-1', name: 'Art', series: [SERIES], priceMinor: null, priceCurrency: null }]);
    chooseAda();
    const withoutPrice = formEntries();

    expect(withPrice).toEqual(withoutPrice);
    expect(withPrice.map(([name]) => name).filter(name => /price|pay|charge|balance|discount/i.test(name))).toEqual([]);
  });
});
