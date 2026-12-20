import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The menu rows are Tailwind utilities in Menu.tsx (the ROW constant). Prettier breaks lines, so the text is flattened before matching.
const menu = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'components', 'components', 'shared', 'Menu.tsx'),
  'utf8',
).replace(/\s+/g, ' ');
const rowBase = /const ROW_BASE = '([^']*)'/.exec(menu)?.[1] ?? '';
const oneLine = /const ROW = `([^`]*)`/.exec(menu)?.[1] ?? '';
const described = /const ROW_DESCRIBED = `([^`]*)`/.exec(menu)?.[1] ?? '';
// What every menu row has, then the height of a one-line row.
const row = `${rowBase} ${oneLine}`;

describe('menu items', () => {
  it('lays out link items like button items (links are rendered for navigation items such as Settings)', () => {
    expect(menu).toMatch(/<Link[^>]*role="menuitem"[^>]*className=\{`[^`]*\$\{[^}]*ROW\}`\}/);
    expect(menu).toMatch(/<Button[\s\S]*?role="menuitem"[\s\S]*?className=\{`[^`]*\$\{[^}]*ROW\}`\}/);
    expect(menu).not.toContain('button[role=menuitem]');
    expect(row).toContain('buxa:no-underline');
    expect(row).toContain('buxa:h-[34px]!');
  });

  it('gives a row with a description its own height and vertical padding, so two lines are not squeezed', () => {
    expect(menu).toContain('it.description ? ROW_DESCRIBED : ROW');
    expect(described).toContain('buxa:h-auto!');
    expect(described).toContain('buxa:py-[var(--s2)]!');
    expect(described).not.toContain('buxa:h-[34px]!');
  });

  it('highlights a row on hover and on keyboard focus, without the focus outline', () => {
    expect(row).toContain('buxa:hover:bg-[var(--hover)]!');
    expect(row).toContain('buxa:focus-visible:bg-[var(--hover)]!');
    expect(row).toContain('buxa:focus-visible:outline-none!');
  });
});
