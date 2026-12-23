import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AnswerText } from './AnswerText';

const html = (text: string) => renderToStaticMarkup(<AnswerText text={text} />);

describe('AnswerText', () => {
  it('renders lines as paragraphs, dashes as a list and double stars as bold', () => {
    const out = html('Two sessions this week.\n\n- **Art**: 14 Dec – 28 Feb\n* Swim\nThat is all.');

    expect(out).toBe(
      '<p><span>Two sessions this week.</span></p>' +
        '<ul><li><strong>Art</strong><span>: 14 Dec – 28 Feb</span></li><li><span>Swim</span></li></ul>' +
        '<p><span>That is all.</span></p>',
    );
  });

  it('leaves markup, links and unpaired stars as text', () => {
    const out = html('<img src=x onerror=alert(1)> [a](javascript:alert(1)) 2 ** 3');

    expect(out).not.toContain('<img');
    expect(out).not.toContain('<a');
    expect(out).toContain('2 ** 3');
  });
});
