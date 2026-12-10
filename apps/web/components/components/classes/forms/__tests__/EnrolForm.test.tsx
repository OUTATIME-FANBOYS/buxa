import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/actions/classes', () => ({ enrolAction: vi.fn() }));

import { EnrolForm } from '@/components/components/classes/forms/EnrolForm';

const campers = [{ id: 'cp1', name: 'Ada Lovelace' }];

describe('EnrolForm (the enrol dialog body)', () => {
  it('sends the mode as the intent, so enrol and waitlist share one form', () => {
    const enrol = renderToStaticMarkup(
      <EnrolForm classId="c1" campers={campers} canOverride={false} mode="enrol" formId="f1" />,
    );
    const waitlist = renderToStaticMarkup(
      <EnrolForm classId="c1" campers={campers} canOverride={false} mode="waitlist" formId="f2" />,
    );
    expect(enrol).toContain('name="intent" value="enrol"');
    expect(waitlist).toContain('name="intent" value="waitlist"');
  });

  it('ties the form to the dialog footer by its id, and has no buttons of its own', () => {
    const html = renderToStaticMarkup(
      <EnrolForm classId="c1" campers={campers} canOverride={false} mode="enrol" formId="enrol-enrol-c1" />,
    );
    expect(html).toContain('id="enrol-enrol-c1"');
    expect(html).not.toContain('<button');
  });

  it('shows the override reason to admins only', () => {
    const staff = renderToStaticMarkup(
      <EnrolForm classId="c1" campers={campers} canOverride={false} mode="enrol" formId="f1" />,
    );
    const admin = renderToStaticMarkup(
      <EnrolForm classId="c1" campers={campers} canOverride={true} mode="enrol" formId="f1" />,
    );
    expect(staff).not.toContain('Override reason');
    expect(admin).toContain('Override reason (admins only)');
  });

  it('offers no camper when there are none in the camp', () => {
    const html = renderToStaticMarkup(
      <EnrolForm classId="c1" campers={[]} canOverride={false} mode="enrol" formId="f1" />,
    );
    expect(html).toContain('No campers in the camp yet');
  });
});
