/*
 * The holding page for production while Buxa is being built. It is switched on by one environment variable, BUXA_HOLDING_PAGE=on,
 * set for the Production environment only (not shared with staging or preview deployments). While it is on:
 *   - the home address shows a plain holding page: no links, no sign-in, no data, and no scripts;
 *   - every other address (including /sign-in, /camp and the API) redirects to the home address with a short notice.
 */

export const HOLDING_NOTICE_PARAM = 'notice';
export const HOLDING_NOTICE = 'building';

/** True only when the flag is exactly "on". Anything else (unset, "off", "1") leaves the app running. */
export function isHoldingPageOn(value: string | undefined): boolean {
  return value === 'on';
}

/** The address a non-home request is sent to while the holding page is on. */
export function holdingRedirectPath(): string {
  return `/?${HOLDING_NOTICE_PARAM}=${HOLDING_NOTICE}`;
}

/** The holding page itself. Static HTML with no scripts, no links and no account information. */
export function holdingPageHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Buxa is being built</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #1f2026; color: #f2f2f4;
    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; padding: 16px; box-sizing: border-box; }
  main { max-width: 520px; text-align: left; }
  h1 { font-size: 28px; margin: 0 0 12px; }
  p { color: #b8bac2; line-height: 1.5; margin: 0 0 12px; }
</style>
</head>
<body>
<main>
  <h1>Buxa is being built right now</h1>
  <p>We are building the app following the designs and the specifications. It is not open yet.</p>
  <p>Please check back soon.</p>
</main>
</body>
</html>`;
}
