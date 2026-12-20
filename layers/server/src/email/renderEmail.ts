import { emailFontStack, emailTokens } from './emailTokens';

/**
 * The one template every transactional email is built from. A template has a header, a body, an optional primary button and an
 * optional code, and a footer that says why the person received the email. It has no field for a child, a medical note or a guardian
 * detail, so none can be rendered by accident.
 */
export interface EmailTemplate {
  subject: string;
  /** The heading shown in the header band, for example the product or camp name. */
  header: string;
  /** Body paragraphs, in order. Plain text only: they are escaped before they reach HTML. */
  paragraphs: string[];
  /** The primary action. The URL must be http or https. */
  button?: { label: string; url: string };
  /** A short code the person types in, for example a check-in code. */
  code?: { label: string; value: string };
  /** Shown last, in small type: why this person received the email. Required. */
  footer: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** Escapes text for HTML element content and quoted attributes. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function assertPlainLine(label: string, value: string): void {
  if (/[\r\n]/.test(value)) {
    throw new Error(`The email ${label} must be one line.`);
  }
}

function assertWebUrl(url: string): void {
  if (!/^https?:\/\/\S+$/.test(url)) {
    throw new Error('The email button link must be an http or https URL.');
  }
}

function assertTemplate(template: EmailTemplate): void {
  assertPlainLine('subject', template.subject);
  assertPlainLine('header', template.header);
  if (template.footer.trim() === '') {
    throw new Error('Every email needs a footer that says why the person received it.');
  }
  if (template.button) {
    assertWebUrl(template.button.url);
  }
}

const PARAGRAPH_STYLE = `margin:0 0 16px 0;font-family:${emailFontStack};font-size:16px;line-height:24px;color:${emailTokens.text};`;

function renderHtml(template: EmailTemplate): string {
  const paragraphs = template.paragraphs.map(text => `<p style="${PARAGRAPH_STYLE}">${escapeHtml(text)}</p>`).join('');

  const button = template.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px 0;"><tr><td style="border-radius:6px;background-color:${emailTokens.brand};">` +
      `<a href="${escapeHtml(template.button.url)}" style="display:inline-block;padding:12px 20px;font-family:${emailFontStack};font-size:16px;font-weight:600;line-height:20px;color:${emailTokens.onBrand};text-decoration:none;border-radius:6px;">` +
      `${escapeHtml(template.button.label)}</a></td></tr></table>`
    : '';

  const code = template.code
    ? `<div style="margin:0 0 24px 0;padding:16px;border-radius:6px;background-color:${emailTokens.brandSoft};">` +
      `<div style="font-family:${emailFontStack};font-size:14px;line-height:20px;color:${emailTokens.brandDeep};">${escapeHtml(template.code.label)}</div>` +
      `<div style="font-family:${emailFontStack};font-size:28px;line-height:36px;font-weight:700;letter-spacing:4px;color:${emailTokens.brandDeep};">${escapeHtml(template.code.value)}</div>` +
      '</div>'
    : '';

  return [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8">',
    `<meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(template.subject)}</title></head>`,
    `<body style="margin:0;padding:24px 16px;background-color:${emailTokens.page};">`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;border-radius:8px;overflow:hidden;">',
    `<tr><td style="padding:20px 24px;background-color:${emailTokens.brand};font-family:${emailFontStack};font-size:20px;line-height:28px;font-weight:700;color:${emailTokens.onBrand};">`,
    `${escapeHtml(template.header)}</td></tr>`,
    `<tr><td style="padding:24px;background-color:${emailTokens.card};">`,
    paragraphs,
    code,
    button,
    '</td></tr>',
    `<tr><td style="padding:16px 24px;background-color:${emailTokens.page};font-family:${emailFontStack};font-size:13px;line-height:20px;color:${emailTokens.textTertiary};">`,
    `${escapeHtml(template.footer)}</td></tr>`,
    '</table></td></tr></table></body></html>',
  ].join('');
}

function renderText(template: EmailTemplate): string {
  const lines: string[] = [template.header, ''];
  for (const paragraph of template.paragraphs) {
    lines.push(paragraph, '');
  }
  if (template.code) {
    lines.push(`${template.code.label}: ${template.code.value}`, '');
  }
  if (template.button) {
    lines.push(`${template.button.label}: ${template.button.url}`, '');
  }
  lines.push(template.footer);

  return lines.join('\n');
}

/** Builds the HTML and plain-text parts of one email. Throws if the template breaks a rule (a multi-line subject, no footer, a non-web link). */
export function renderEmail(template: EmailTemplate): RenderedEmail {
  assertTemplate(template);

  return {
    subject: template.subject,
    html: renderHtml(template),
    text: renderText(template),
  };
}
