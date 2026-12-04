import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BookingState } from '@buxa/shared';

// The form's state comes from useActionState. The tests set it directly, so each state can be drawn without a server.
const hoisted = vi.hoisted(() => ({ state: undefined as BookingState | undefined }));
vi.mock('react', async importOriginal => {
  const actual = await importOriginal<typeof import('react')>();

  return {
    ...actual,
    useActionState: (_action: unknown, initial: unknown) => [hoisted.state ?? initial, () => undefined, false],
  };
});
vi.mock('@/actions/scheduling', () => ({ createBookingAction: vi.fn() }));

const { BookingForm } = await import('../BookingForm');

const POOL = '6f1d8c2e-2b1a-4c3d-9e8f-123456789abc';
const BOOKING = '2f1d8c2e-2b1a-4c3d-9e8f-123456789abc';
const spans = [
  {
    id: BOOKING,
    poolId: POOL,
    quantity: 10,
    startsAt: '2026-12-02T22:00:00.000Z',
    endsAt: '2026-12-03T02:00:00.000Z',
    label: 'Rosa Delgado, 10 units, 3 Dec, 09:00 to 3 Dec, 13:00',
  },
];
const props = {
  pools: [{ id: POOL, name: 'Canoes', units: 12 }],
  people: [{ id: 'p-1', name: 'Rosa Delgado' }],
  spans,
  timeZone: 'Australia/Sydney',
  clockFormat: '24h' as const,
};

describe('BookingForm: the fields a booking needs', () => {
  it('labels every field and asks for the resource, the start, the end and the units', () => {
    hoisted.state = undefined;
    const html = renderToStaticMarkup(<BookingForm {...props} />);

    expect(html).toContain('>Resource<');
    expect(html).toContain('>Starts<');
    expect(html).toContain('>Ends<');
    expect(html).toContain('>Units<');
    expect(html).toContain('>For (optional)<');
    expect(html).toContain('Canoes (12 units)');
  });

  it('says the times are in the camp zone', () => {
    hoisted.state = undefined;

    expect(renderToStaticMarkup(<BookingForm {...props} />)).toContain('Australia/Sydney');
  });

  it('asks nothing about a reason until a booking breaks a rule', () => {
    hoisted.state = undefined;
    const html = renderToStaticMarkup(<BookingForm {...props} />);

    expect(html).not.toContain('name="reason"');
    expect(html).toContain('>Book<');
  });
});

describe('BookingForm: a booking that breaks a camp rule asks for a reason', () => {
  it('shows the rule in plain words and a required reason field, and the button says so', () => {
    hoisted.state = {
      status: 'rule-break',
      message: 'This booking breaks a camp rule. Give a reason to book it anyway.',
      violations: [{ kind: 'rest-period', subjectId: 'p-1', bookingIds: [BOOKING], interval: { start: 0, end: 1 } }],
      fieldErrors: { reason: 'Say why this booking is needed.' },
    };
    const html = renderToStaticMarkup(<BookingForm {...props} />);

    expect(html).toContain('This booking breaks a camp rule');
    expect(html).toContain('This person would have less rest between bookings');
    expect(html).toContain('>Reason<');
    expect(html).toContain('name="reason"');
    expect(html).toContain('aria-required="true"');
    expect(html).toContain('Say why this booking is needed.');
    expect(html).toContain('Book with reason');
  });
});

describe('BookingForm: a clash is refused with the booking named', () => {
  it('names the bookings that clash and the span that needs more units', () => {
    hoisted.state = {
      status: 'full',
      message: 'The resource is fully booked for that time.',
      clashes: [
        {
          poolId: POOL,
          startsAt: '2026-12-02T23:00:00.000Z',
          endsAt: '2026-12-03T01:00:00.000Z',
          usage: 13,
          capacity: 12,
          bookingIds: [BOOKING],
        },
      ],
    };
    const html = renderToStaticMarkup(<BookingForm {...props} />);

    expect(html).toContain('The resource is fully booked for that time.');
    expect(html).toContain('Needs 13 of 12 units');
    expect(html).toContain('Clashes with: Rosa Delgado, 10 units, 3 Dec, 09:00 to 3 Dec, 13:00');
  });
});

describe('BookingForm: other outcomes', () => {
  it('shows a saved booking and a plain error next to the form', () => {
    hoisted.state = { status: 'saved', message: 'Booking saved.' };
    expect(renderToStaticMarkup(<BookingForm {...props} />)).toContain('Booking saved.');

    hoisted.state = { status: 'error', message: 'Resource not found' };
    expect(renderToStaticMarkup(<BookingForm {...props} />)).toContain('Resource not found');
  });
});
