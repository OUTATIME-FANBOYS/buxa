import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UiProvider } from '@buxa/middleware/providers/providers';
import { EMPTY_RULE_VALUES } from '@buxa/shared';

vi.mock('@/actions/scheduling', () => ({ upsertRuleAction: vi.fn(), deleteRuleAction: vi.fn() }));

const { RulesList } = await import('../RulesList');
const { RuleForm } = await import('../RuleForm');
const NoDialog = () => null;
const POOL = '6f1d8c2e-2b1a-4c3d-9e8f-123456789abc';
const render = (node: React.ReactNode) => renderToStaticMarkup(<UiProvider Dialog={NoDialog}>{node}</UiProvider>);

describe('RulesList', () => {
  it('shows each rule in plain words with Edit and Delete', () => {
    const html = render(
      <RulesList
        rules={[
          {
            id: 'r-1',
            kind: 'Working hours',
            description: 'Up to 10 hours a day for each person.',
            initial: EMPTY_RULE_VALUES,
          },
        ]}
        pools={[]}
        timeZone="Australia/Sydney"
      />,
    );

    expect(html).toContain('Up to 10 hours a day for each person.');
    expect(html).toContain('aria-label="Edit Working hours"');
    expect(html).toContain('aria-label="Delete Working hours"');
  });

  it('says what happens with no rules', () => {
    expect(render(<RulesList rules={[]} pools={[]} timeZone="Australia/Sydney" />)).toContain(
      'Without rules, bookings are checked for units only.',
    );
  });
});

describe('RuleForm: each kind asks for its own fields', () => {
  const form = (kind: 'working-hours' | 'rest-period' | 'opening-hours') =>
    renderToStaticMarkup(
      <RuleForm
        formId="add-rule-form"
        initial={{ ...EMPTY_RULE_VALUES, kind }}
        pools={[{ id: POOL, name: 'Canoes' }]}
        timeZone="Australia/Sydney"
      />,
    );

  it('asks for hours a day for working hours', () => {
    const html = form('working-hours');

    expect(html).toContain('>Most hours a day<');
    expect(html).not.toContain('name="closes"');
  });

  it('asks for rest hours for rest between bookings', () => {
    const html = form('rest-period');

    expect(html).toContain('>Least hours of rest<');
    expect(html).not.toContain('>Most hours a day<');
  });

  it('asks for the resource, the days and the opening and closing times for opening hours', () => {
    const html = form('opening-hours');

    expect(html).toContain('>Resource<');
    expect(html).toContain('>First day<');
    expect(html).toContain('>Last day<');
    expect(html).toContain('>Opens<');
    expect(html).toContain('>Closes<');
    expect(html).toContain('Australia/Sydney');
  });
});
