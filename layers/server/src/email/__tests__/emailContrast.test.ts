import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { emailTokens } from '../emailTokens';

/** WCAG 2.x relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map(offset => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;

    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);

  return (light + 0.05) / (dark + 0.05);
}

/** Every text colour the email uses, with the background it is drawn on. Each pair must reach WCAG AA (4.5:1). */
const textOnBackground: Array<[text: keyof typeof emailTokens, background: keyof typeof emailTokens]> = [
  ['text', 'card'],
  ['textSecondary', 'card'],
  ['textTertiary', 'card'],
  ['textTertiary', 'page'],
  ['onBrand', 'brand'],
  ['brandDeep', 'card'],
  ['brandDeep', 'brandSoft'],
];

describe('email colour contrast', () => {
  it.each(textOnBackground)('%s on %s reaches WCAG AA (4.5:1)', (text, background) => {
    expect(contrastRatio(emailTokens[text], emailTokens[background])).toBeGreaterThanOrEqual(4.5);
  });

  it('uses the same colour values as the design tokens in apps/web/styles/tokens.css', () => {
    const tokensCss = readFileSync(
      fileURLToPath(new URL('../../../../../apps/web/styles/tokens.css', import.meta.url)),
      'utf8',
    ).toLowerCase();
    for (const [name, value] of Object.entries(emailTokens)) {
      expect(tokensCss, `${name} = ${value}`).toContain(`: ${value};`);
    }
  });
});
