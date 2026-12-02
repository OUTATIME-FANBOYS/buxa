import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CheckInState } from '@buxa/shared';
import type { PersonCard } from '@buxa/shared';
import { ResultPanel } from '@/components/components/attendance';
import { settle } from '@buxa/domain';

vi.mock('@buxa/server/composers/operations/attendance/checkIn', () => ({
  checkInAction: () => settle(() => ({ kind: 'ok', value: { ok: false, reason: 'archived' } })),
}));
vi.mock('@buxa/server/composers/operations/attendance/checkOut', () => ({
  checkOutAction: () => settle(() => ({ kind: 'ok', value: { ok: false, reason: 'not_on_site' } })),
}));

const onSiteCard = (isMinor: boolean | null) =>
  ({
    person: { id: 'p-2', givenName: 'Mia', familyName: 'Cole', status: 'valid', roles: ['camper'] },
    onSiteSince: '2027-07-03T08:12:00.000Z',
    checkOut: {
      isMinor,
      pickupOptions: [{ personId: 'g-1', name: 'Grace Cole', relationship: 'Mother' }],
    },
  }) as unknown as PersonCard;

/** The whole <button> tag that holds the given label, so a test can read its attributes. */
const buttonWith = (html: string, label: string) => html.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0] ?? '';

const card = {
  person: { id: 'p-1', givenName: 'Ada', familyName: 'Lee', status: 'valid', roles: [] },
  onSiteSince: null,
} as unknown as PersonCard;
const props = {
  timeZone: 'Europe/London',
  clockFormat: '24h' as const,
  canOverride: false,
  onCheckIn: () => undefined,
  onClear: () => undefined,
};
const render = (state: CheckInState, extra: Partial<typeof props> = {}) =>
  renderToStaticMarkup(<ResultPanel state={state} {...props} {...extra} />);

describe('ResultPanel', () => {
  it('waits for the next person when idle', () => {
    expect(render({ phase: 'idle' })).toContain('Ready for the next person');
  });
  it('says a code was not recognised, and shows a lookup error', () => {
    expect(render({ phase: 'unknown' })).toContain('Code not recognised');
    expect(render({ phase: 'error', message: 'Service is down.' })).toContain('Service is down.');
  });
  it('shows the person with an enabled check-in when they can be checked in', () => {
    const html = render({ phase: 'ready', card, method: 'qr' });
    expect(html).toContain('Ada Lee');
    expect(html).toContain('>Check in</button>');
    expect(html).not.toContain('disabled=""');
  });
  it('disables the action while the check-in is being sent', () => {
    expect(render({ phase: 'submitting', card, method: 'qr' })).toContain('Checking in…');
  });
  it('shows a refusal with a way to clear for the next person', () => {
    const html = render({
      phase: 'refused',
      card,
      method: 'qr',
      refusal: { reason: 'archived' },
    } as unknown as CheckInState);
    expect(html).toContain('Clear and scan the next person');
  });
  it('still confirms a check-in of an unassigned camper, and flags it in small text', () => {
    const state = {
      phase: 'done',
      card,
      entry: { checkedInAt: '2027-07-03T09:00:00.000Z' },
      overridden: false,
      unassigned: true,
    } as unknown as CheckInState;
    const html = render(state);
    expect(html).toContain('Ada Lee checked in');
    expect(html).toContain('Not assigned to a group in this session');
  });
  it('does not flag a camper who is assigned to the session', () => {
    const state = {
      phase: 'done',
      card,
      entry: { checkedInAt: '2027-07-03T09:00:00.000Z' },
      overridden: false,
      unassigned: false,
    } as unknown as CheckInState;
    expect(render(state)).not.toContain('Not assigned to a group in this session');
  });
  it('confirms a check-in and says whether an override is on record', () => {
    const state = {
      phase: 'done',
      card,
      entry: { checkedInAt: '2027-07-03T09:00:00.000Z' },
      overridden: true,
    } as unknown as CheckInState;
    const html = render(state);
    expect(html).toContain('Ada Lee checked in');
    expect(html).toContain('with an override on record');
  });

  describe('a person already on site', () => {
    it('shows Check out for an adult and no Check in', () => {
      const html = render({ phase: 'ready', card: onSiteCard(false), method: 'qr' });
      expect(html).toContain('On site since');
      expect(buttonWith(html, 'Check out')).not.toContain('disabled');
      expect(html).not.toContain('>Check in</button>');
      expect(html).not.toContain('Already on site');
    });

    it('shows the collector choice for a camper, and Check out stays disabled until one is picked', () => {
      const html = render({ phase: 'ready', card: onSiteCard(true), method: 'qr' });
      expect(html).toContain('Who is collecting?');
      expect(html).toContain('Grace Cole');
      expect(buttonWith(html, 'Check out')).toContain('disabled');
      expect(html).not.toContain('>Check in</button>');
    });

    it('offers Cancel next to Check out so staff can scan the next person', () => {
      expect(render({ phase: 'ready', card: onSiteCard(false), method: 'qr' })).toContain('>Cancel</button>');
    });
  });

  describe('a person not on site', () => {
    it('shows Check in only, with no check-out choice', () => {
      const html = render({ phase: 'ready', card, method: 'qr' });
      expect(html).toContain('>Check in</button>');
      expect(html).not.toContain('>Check out</button>');
      expect(html).not.toContain('Who is collecting?');
    });
  });
});
