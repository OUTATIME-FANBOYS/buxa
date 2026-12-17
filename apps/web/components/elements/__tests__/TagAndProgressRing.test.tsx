import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProgressRing, Tag } from '@/components/elements';

describe('Tag', () => {
  it('shows its label and a dot by default', () => {
    const html = renderToStaticMarkup(<Tag tone="success">Waitlist</Tag>);
    expect(html).toContain('Waitlist');
    expect(html).toContain('aria-hidden="true"');
  });

  it('hides the dot when asked', () => {
    expect(renderToStaticMarkup(<Tag dot={false}>Due</Tag>)).not.toContain('aria-hidden');
  });

  it('maps each tone to its token colours', () => {
    expect(renderToStaticMarkup(<Tag tone="danger">x</Tag>)).toContain('var(--crit-soft)');
    expect(renderToStaticMarkup(<Tag tone="warning">x</Tag>)).toContain('var(--warn-ink)');
    expect(renderToStaticMarkup(<Tag tone="success">x</Tag>)).toContain('var(--ok-soft)');
    expect(renderToStaticMarkup(<Tag tone="info">x</Tag>)).toContain('var(--f-info)');
    expect(renderToStaticMarkup(<Tag tone="accent">x</Tag>)).toContain('var(--accent-soft)');
  });
});

describe('Tag glass', () => {
  it('is flat unless asked, so other tags keep their chip', () => {
    const html = renderToStaticMarkup(<Tag tone="info">x</Tag>);
    expect(html).not.toContain('backdrop-blur');
    expect(html).not.toContain('tone-info');
  });

  it('gives the Pill recipe with the tone classes when glass is on', () => {
    const html = renderToStaticMarkup(
      <Tag tone="info" glass>
        x
      </Tag>,
    );
    expect(html).toContain('tone-info');
    expect(html).toContain('backdrop-blur-[12px]');
    expect(html).toContain('backdrop-saturate-[160%]');
    expect(html).toContain('var(--glass-highlight)');
    expect(html).toContain('var(--tone-soft)');
  });
});

describe('ProgressRing', () => {
  it('shows the percentage in the centre and the label below', () => {
    const html = renderToStaticMarkup(<ProgressRing value={76} label="filled" />);
    expect(html).toContain('76%');
    expect(html).toContain('>filled</span>');
  });

  it('needs no label when the card beside it names the figure', () => {
    expect(renderToStaticMarkup(<ProgressRing value={40} />)).not.toContain('<span class="buxa:text-center');
  });

  it('rounds and clamps the value', () => {
    expect(renderToStaticMarkup(<ProgressRing value={33.6} label="x" />)).toContain('34%');
    expect(renderToStaticMarkup(<ProgressRing value={250} label="x" />)).toContain('100%');
    expect(renderToStaticMarkup(<ProgressRing value={-4} label="x" />)).toContain('0%');
  });

  it('fills the arc to the value and describes it with the summary when given', () => {
    const html = renderToStaticMarkup(<ProgressRing value={50} label="x" size={100} stroke={10} summary="5 of 10" />);
    const c = 2 * Math.PI * 45;
    expect(html).toContain(`stroke-dasharray="${(50 / 100) * c} ${c}"`);
    expect(html).toContain('aria-label="5 of 10"');
  });
});
