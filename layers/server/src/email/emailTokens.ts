/**
 * Colours for transactional email, copied from the design tokens in apps/web/styles/tokens.css. Email clients ignore CSS files, so the
 * values are written inline; the email tests read tokens.css and fail if any value here drifts from it.
 */
export const emailTokens = {
  /** --bg: the page behind the card. */
  page: '#e7ecef',
  /** --surface: the card. */
  card: '#f0f3f6',
  /** --text: body text. */
  text: '#272932',
  /** --text-2: secondary text. */
  textSecondary: '#4a4e5c',
  /** --text-3: footer text. */
  textTertiary: '#5a5f6e',
  /** --accent / --f-brand: header band and primary button. */
  brand: '#0f7173',
  /** --on-solid: text on the brand colour. */
  onBrand: '#ffffff',
  /** --accent-deep: links and the code panel text. */
  brandDeep: '#0a4f51',
  /** --accent-soft: the code panel. */
  brandSoft: '#d3eaea',
} as const;

export type EmailColour = keyof typeof emailTokens;

export const emailFontStack = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
