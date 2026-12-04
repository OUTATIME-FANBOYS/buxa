import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/actions/scheduling', () => ({ createPoolAction: vi.fn(), updatePoolAction: vi.fn() }));

const { PoolForm } = await import('../PoolForm');

describe('PoolForm', () => {
  it('labels the name, the units and the notes, and marks the required ones', () => {
    const html = renderToStaticMarkup(<PoolForm formId="add-resource-form" />);

    expect(html).toContain('>Name<');
    expect(html).toContain('>Units<');
    expect(html).toContain('>Notes<');
    expect(html).toContain('name="units"');
    expect(html).toContain('aria-required="true"');
  });

  it('posts an id only when a resource is being edited', () => {
    expect(renderToStaticMarkup(<PoolForm formId="add-resource-form" />)).not.toContain('name="id"');

    const html = renderToStaticMarkup(
      <PoolForm
        formId="edit-resource-1"
        pool={{ id: '11111111-1111-4111-8111-111111111111', name: 'Canoes', units: 12, notes: 'Red hulls' }}
      />,
    );
    expect(html).toContain('name="id"');
    expect(html).toContain('value="Canoes"');
    expect(html).toContain('Red hulls');
  });
});
