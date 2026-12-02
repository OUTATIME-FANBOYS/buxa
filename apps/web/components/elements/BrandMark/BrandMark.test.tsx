import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BRAND_MARK_PATHS, BRAND_TILE_COLOUR, brandMarkSvg } from '@buxa/shared/brand/mark';
import { holdingPageHtml } from '@/config/holdingPage';
import { BrandMark } from '@/components/elements';

const favicon = readFileSync(new URL('../../../app/icon.svg', import.meta.url), 'utf8');

describe('the Buxa mark', () => {
  it('draws every shared path in the app BrandMark', () => {
    const html = renderToStaticMarkup(<BrandMark />);
    for (const path of BRAND_MARK_PATHS) {
      expect(html).toContain(`d="${path.d}"`);
    }
    expect(html).toContain(`fill="${BRAND_TILE_COLOUR}"`);
  });

  it('draws the same path data on the holding page', () => {
    const html = holdingPageHtml('Buxa is being forged');
    for (const path of BRAND_MARK_PATHS) {
      expect(html).toContain(`d="${path.d}"`);
    }
    expect(html).toContain(brandMarkSvg());
  });

  it('keeps the static favicon in step with the shared paths', () => {
    for (const path of BRAND_MARK_PATHS) {
      expect(favicon).toContain(`d="${path.d}"`);
    }
  });

  it('gives the holding page the same mark as the shared SVG string, with no script or link', () => {
    const html = holdingPageHtml('Buxa is being forged');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<a\s/i);
    expect(brandMarkSvg()).toMatch(/^<svg width="32" height="32" viewBox="0 0 32 32"/);
  });
});
