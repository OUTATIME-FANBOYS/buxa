import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The phone block of each stylesheet: everything inside the first `@media (max-width: 720px)` after the given marker. */
// Prettier breaks rules over several lines, so the stylesheet text is flattened to one line before matching.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\s+/g, ' ');
const attendance = read('./features/attendance.css');
const phoneBlock = attendance.slice(
  attendance.indexOf('@media (max-width: 720px)'),
  attendance.indexOf('.log-toolbar'),
);
const tsx = (path: string) => read(`../components/components/${path}`);

describe('sign-in on a phone', () => {
  it('the single column may shrink below its widest child, so the page does not scroll sideways', () => {
    const responsive = read('./responsive.css');
    expect(responsive).toContain('.auth { grid-template-columns: minmax(0, 1fr);');
    expect(responsive).not.toMatch(/\.auth \{ grid-template-columns: 1fr;/);
  });
});

describe('phone layout for check-in, on site and the log', () => {
  it('the camera button is full width, primary and at least the control height', () => {
    expect(phoneBlock).toContain('.scan-panel .btn-camera { width: 100%; min-height: var(--control-h); }');
    expect(tsx('attendance/ScanPanel.tsx')).toContain('btn-camera');
  });

  it('on site cards keep the name and the compact check-out button in one row, and the dialog buttons share a row', () => {
    expect(phoneBlock).not.toContain('.onsite-head { flex-direction: column; align-items: stretch; }');
    expect(phoneBlock).toContain('.checkout-actions .button { flex: 1 1 0; }');
    expect(tsx('attendance/OnSiteRow.tsx')).toContain('size="header"');
    expect(tsx('attendance/CheckOutPanel.tsx')).toContain('className="checkout-actions"');
  });

  it('the log stacks each visit, with a label in front of each value', () => {
    expect(phoneBlock).toContain('.log-table thead { display: none; }');
    expect(phoneBlock).toContain('content: attr(data-label);');
    const log = tsx('attendance/LogTable.tsx');
    // Each column's label comes from the shared field list, so the phone stack reads the same words as the header.
    expect(log).toContain('data-label={ATTENDANCE_FIELD_LABELS[field]}');
  });

  it('the result comes right after the scan controls on a phone', () => {
    expect(attendance).toContain("grid-template-areas: 'input' 'result';");
    expect(tsx('attendance/CheckInConsole.tsx')).toContain('className="checkin-search"');
  });

  it('all touch controls use the 44px control height token, not a literal', () => {
    expect(attendance).toMatch(/\.name-result, \.choice \{ min-height: 44px; \}/);
    expect(read('./tokens.css')).toContain('--control-h: 44px');
  });

  it('the check-in tabs are 44px on a coarse pointer, through the small-button rule, and share the phone width', () => {
    expect(read('./components/button.css')).toMatch(
      /@media \(pointer: coarse\) \{ \.button--sm, \.button--header, \.button--icon-only \{ height: var\(--control-touch\); \}/,
    );
    expect(tsx('attendance/CheckInTabs.tsx')).toContain('className="session-tabs"');
    expect(attendance).toContain('.segmented.session-tabs button { flex: 1 1 0; min-width: 0;');
  });
});

// Added with the Add person dialog: the form keeps 44px controls and 16px inputs on a touch screen, and its own compact height elsewhere.
describe('Add person form on a touch screen', () => {
  const people = read('./features/people.css');
  it('uses the touch target height and 16px inputs on a coarse pointer', () => {
    expect(people).toContain('@media (pointer: coarse) { /* Touch');
    expect(people).toContain('form.person-form { --control-h: var(--control-touch); }');
    expect(people).toMatch(
      /\.person-form input:not\(\[type='checkbox'\]\), \.person-form select \{ font-size: 16px; \}/,
    );
    expect(read('./tokens.css')).toContain('--control-touch: 44px');
  });
});

// The settings page's classes are Tailwind utilities on its markup, in components/components/camp/settings/styles.ts.
const settingsStyles = read('../components/components/camp/settings/styles.ts');
const settingsPage = read('../components/views/kanban/Settings.tsx');
const cardSegmented = read('../components/components/camp/settings/AppearanceCard.tsx');
const timeFormatCard = read('../components/components/camp/settings/TimeFormatCard.tsx');

describe('settings grid', () => {
  it('is one full-width column at every width, with no fixed page width', () => {
    expect(settingsStyles).toContain(
      "SETTINGS_GRID = 'buxa:grid buxa:grid-cols-[minmax(0,1fr)] buxa:gap-[var(--s5)] buxa:items-stretch'",
    );
    expect(settingsPage).toContain('className={`settings-grid ${SETTINGS_GRID}`}');
    expect(settingsStyles).not.toMatch(/SETTINGS_GRID = '[^']*repeat\(2/);
    expect(settingsStyles).not.toContain('1280px');
    expect(settingsPage).toContain('className="page settings-page buxa:max-w-none!"');
  });

  it('keeps the segmented controls (theme, clock) inside their card at every width', () => {
    expect(settingsStyles).toContain(
      "CARD_SEGMENTED = 'buxa:flex! buxa:w-full buxa:max-w-full buxa:min-w-0 buxa:box-border! buxa:[&_button]:h-auto!",
    );
    expect(settingsStyles).toContain('buxa:[&_button]:flex-[1_1_0]!');
    expect(settingsStyles).toContain('buxa:[&_button]:min-w-0!');
    expect(settingsStyles).toContain('buxa:[&_button]:[overflow-wrap:anywhere]!');
    expect(cardSegmented).toContain('className={CARD_SEGMENTED}');
    expect(timeFormatCard).toContain('className={CARD_SEGMENTED}');
  });
});
