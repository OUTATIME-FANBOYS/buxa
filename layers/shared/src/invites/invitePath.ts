import { ROUTES } from '../config/routes';

/** Where an invite link lives: /invite/<token>. The token only ever holds base64url characters, so it needs no escaping. */
export const invitePath = (token: string): string => `/invite/${encodeURIComponent(token)}`;

const INVITE_PATH = /^\/invite\/[A-Za-z0-9_-]{43}$/;
/** A parent's one-time guardian link (docs/specs/parent-portal.md): /parent/link/<token>. Same token shape as an invite. */
const PARENT_LINK_PATH = /^\/parent\/link\/[A-Za-z0-9_-]{43}$/;

/**
 * The page a `next` value names, when it names one. Only an invite path or a parent link path of this app is allowed, so a `next`
 * value cannot send someone to another site. Anything else is null: no explicit page, so the caller picks the person's home.
 */
export function explicitNext(value: string | null | undefined): string | null {
  return value && (INVITE_PATH.test(value) || PARENT_LINK_PATH.test(value)) ? value : null;
}

/** The page to go to after sign-in when a form carries a `next` value: that page if it is allowed, else the camp home. */
export function safeNext(value: string | null | undefined): string {
  return explicitNext(value) ?? ROUTES.camp;
}

/** Where a parent's one-time link lives: /parent/link/<token>. */
export const parentLinkPath = (token: string): string => `/parent/link/${encodeURIComponent(token)}`;

/** The camp's dev outbox page. It exists only when ENABLE_DEV_OUTBOX is 1. */
