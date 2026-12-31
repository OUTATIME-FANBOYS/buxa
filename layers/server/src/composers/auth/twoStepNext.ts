import { ROUTES } from '@buxa/shared/config/routes';
import { safeNext } from '@buxa/shared/invites/invitePath';

const OWN_PAGES: readonly string[] = [ROUTES.newPassword, ROUTES.changePassword];

/** Where to go after the code: a password page, an invite or family link, else the camp home. Never another site. */
export const twoStepNext = (next: string | null | undefined): string =>
  next && OWN_PAGES.includes(next) ? next : safeNext(next);
