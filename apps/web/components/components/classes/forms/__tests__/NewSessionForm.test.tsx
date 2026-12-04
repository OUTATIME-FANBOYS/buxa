import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { NewSessionForm } from '@/components/components/classes/forms';

vi.mock('@/actions/classes', () => ({ createSessionAction: vi.fn() }));

describe('NewSessionForm: a session is a date range', () => {
  it('asks for a name, a description and a start and an end date, picked as dates', () => {
    const html = renderToStaticMarkup(<NewSessionForm variant="dialog" />);
    expect(html).toContain('Session name');
    expect(html).toContain('Description');
    expect(html).toContain('name="startsOn"');
    expect(html).toContain('name="endsOn"');
    expect(html).toContain('>Start<');
    expect(html).toContain('>End<');
    expect(html).toContain('type="date"');
  });

  it('keeps the actions out of the body in a dialog: the dialog footer holds them, tied by the form id', () => {
    const html = renderToStaticMarkup(<NewSessionForm variant="dialog" formId="new-session-form" />);
    expect(html).toContain('id="new-session-form"');
    expect(html).not.toContain('Create session');
    expect(html).not.toContain('>Cancel<');
  });

  it('has no time, camp size, location, instructor or ratio fields', () => {
    const html = renderToStaticMarkup(<NewSessionForm variant="dialog" />);
    expect(html).not.toContain('datetime-local');
    expect(html).not.toContain('Instructor ratio');
    expect(html).not.toContain('Camp Size');
    expect(html).not.toContain('Location');
  });

  it('has a Price section (for information only), an age range, and no early-bird price (issue #459)', () => {
    const html = renderToStaticMarkup(<NewSessionForm variant="page" />);
    expect(html).toContain('For information only. Nothing is charged.');
    expect(html).toContain('name="priceAmount"');
    expect(html).toContain('name="priceCurrency"');
    expect(html).toContain('name="ageMin"');
    expect(html).toContain('name="ageMax"');
    expect(html).not.toContain('name="earlyBirdAmount"');
    expect(html).not.toContain('price-block');
  });

  it('has the discount fields: a percentage or amount choice, a value, and an until day (issue #459)', () => {
    const html = renderToStaticMarkup(<NewSessionForm variant="page" />);
    expect(html).toContain('aria-label="Discount type"');
    expect(html).toContain('>Percentage<');
    expect(html).toContain('>Amount<');
    expect(html).toContain('name="discountType"');
    expect(html).toContain('name="discountValue"');
    expect(html).toContain('name="discountUntil"');
    expect(html).toContain('Discount applies until');
    expect(html).toContain('until and including this day, in the camp');
  });

  it('shows Percentage selected, but posts no discount type until a discount value or end day is entered', () => {
    const html = renderToStaticMarkup(<NewSessionForm variant="page" />);
    // Percentage is the first option; the first aria-checked in the markup is its, and it is true.
    expect(html.indexOf('aria-checked="true"')).toBeGreaterThan(-1);
    expect(html.indexOf('aria-checked="true"')).toBeLessThan(html.indexOf('aria-checked="false"'));
    expect(html).toContain('<input type="hidden" name="discountType" value=""');
  });

  it('marks the three required fields once each, with aria-required, and draws no fieldset', () => {
    const html = renderToStaticMarkup(<NewSessionForm variant="dialog" />);
    expect(html).not.toContain('* *');
    expect(html.match(/class="field-required"/g)).toHaveLength(3);
    expect(html.match(/aria-required="true"/g)).toHaveLength(3);
    expect(html).not.toContain('<fieldset');
  });

  it('renders a Show on the public pages tick box, unticked by default, that posts isPublic=on when ticked', () => {
    const html = renderToStaticMarkup(<NewSessionForm variant="dialog" />);
    expect(html).toContain('Show this session on the public pages');
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*name="isPublic"[^>]*value="on"/);
    expect(html).not.toMatch(/name="isPublic"[^>]*checked/);
  });

  it('turns off the browser bubbles, so the app shows its own errors', () => {
    expect(renderToStaticMarkup(<NewSessionForm variant="dialog" />)).toContain('<form noValidate=""');
  });
});
