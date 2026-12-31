/*
 * The holding page for production while Buxa is being built. In Vercel Production it is on unless BUXA_HOLDING_PAGE is exactly
 * "off", so a lost or mistyped variable does not open the app. Everywhere else it is on only for BUXA_HOLDING_PAGE=on. While it is on:
 *   - the home address shows a plain holding page: no links, no sign-in, no data, and no scripts;
 *   - every other address (including /sign-in, /camp and the API) redirects to the home address with a short notice.
 * The colours are the sign-in page's (apps/web/styles/tokens.css), copied here because this page is served without the app's styles.
 */

import { brandMarkSvg } from '@buxa/shared/brand/mark';

export const HOLDING_NOTICE_PARAM = 'notice';
export const HOLDING_NOTICE = 'building';

/** The headline, one of these at random on each visit. */
export const HOLDING_MESSAGES: readonly string[] = [
  'Buxa is being forged right now',
  'Buxa is being forged, one piece at a time',
  'Something solid is being forged: Buxa',
  'Buxa is being forged this very minute',
];

/** Production opens only for exactly "off"; any other environment shows the page only for exactly "on". */
export function isHoldingPageOn(value: string | undefined, vercelEnv?: string): boolean {
  return vercelEnv === 'production' ? value !== 'off' : value === 'on';
}

/** A headline for this visit. `random` returns a number in [0, 1); tests pass a fixed value. */
export function pickHoldingMessage(random: () => number = Math.random): string {
  const index = Math.min(HOLDING_MESSAGES.length - 1, Math.floor(random() * HOLDING_MESSAGES.length));

  return HOLDING_MESSAGES[index] ?? HOLDING_MESSAGES[0] ?? '';
}

/** The address a non-home request is sent to while the holding page is on. */
export function holdingRedirectPath(): string {
  return `/?${HOLDING_NOTICE_PARAM}=${HOLDING_NOTICE}`;
}

/** The Buxa mark, drawn from the same path data as BrandMark in the app (@buxa/shared/brand/mark). */
const MARK = brandMarkSvg();

/** Escapes text for HTML. The headline comes from the list above, but the rule costs nothing. */
const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);

/** The holding page itself. Static HTML with no scripts, no links and no account information. */
export function holdingPageHtml(message: string = pickHoldingMessage()): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Buxa</title>
<style>
  :root {
    color-scheme: light dark;
    --glow: radial-gradient(120% 90% at 0% 0%, rgba(240, 93, 94, 0.12) 0%, rgba(240, 93, 94, 0) 60%),
      radial-gradient(90% 70% at 100% 100%, rgba(11, 90, 94, 0.18) 0%, rgba(11, 90, 94, 0) 60%);
    --bg: #eef1f4;
    --fg: #272932;
    --fg-2: #4a4e5c;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --glow: radial-gradient(120% 90% at 0% 0%, rgba(240, 93, 94, 0.3) 0%, rgba(240, 93, 94, 0) 60%),
        radial-gradient(90% 70% at 100% 100%, rgba(127, 214, 208, 0.16) 0%, rgba(127, 214, 208, 0) 60%);
      --bg: #1b1f29;
      --fg: #e7ecef;
      --fg-2: #b9bec9;
    }
  }
  html, body { margin: 0; min-height: 100%; }
  body {
    min-height: 100vh;
    background: var(--glow), var(--bg);
    color: var(--fg);
    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
  }
  header { display: flex; align-items: center; gap: 10px; padding: 20px 24px; font-weight: 700; font-size: 20px; }
  header svg { display: block; }
  main { flex: 1; display: grid; place-items: center; padding: 16px 24px 64px; box-sizing: border-box; }
  .card { max-width: 560px; }
  h1 { font-size: clamp(26px, 4vw, 36px); line-height: 1.2; margin: 0 0 14px; }
  p { color: var(--fg-2); line-height: 1.5; margin: 0; font-size: 16px; }
</style>
</head>
<body>
<header>${MARK}<span>Buxa</span></header>
<main>
  <div class="card">
    <h1>${escapeHtml(message)}.</h1>
    <p>Please check back soon.</p>
  </div>
</main>
</body>
</html>`;
}
