/**
 * Who may manage CMS users. Two roles: an owner manages users, an editor edits content and their own account. The first owner
 * is made by `npm run seed:owner`, never from a browser.
 *
 * Only types come from Payload, so the repository's tests can load this file without the site's dependencies.
 */
import type { Access, CollectionBeforeChangeHook, CollectionBeforeDeleteHook, FieldAccess, Where } from 'payload';

export class Refused extends Error {
  status = 403;
  isPublic = true;
}

const isOwner = (user: unknown): boolean => (user as { role?: string } | null | undefined)?.role === 'owner';

export const ownersOnly: Access = ({ req }) => isOwner(req.user);
export const ownerField: FieldAccess = ({ req }) => isOwner(req.user);

export const selfOrOwner: Access = ({ req }) => {
  if (!req.user) {
    return false;
  }
  const self: Where = { id: { equals: req.user.id } };

  return isOwner(req.user) || self;
};

/**
 * No account is created by someone who is not signed in. This runs even where access rules are overridden, which is how
 * Payload's own first-user registration creates its account. The seed script says so in its request context.
 */
export const refusePublicCreate = ({
  operation,
  req,
}: {
  operation: string;
  req: { user?: unknown; context?: unknown };
}) => {
  const seeding = (req.context as { seedOwner?: boolean } | undefined)?.seedOwner === true;
  if (operation === 'create' && !req.user && !seeding) {
    throw new Refused('New users are added by an owner.');
  }
};

// Only owners manage users, and no owner can remove their own ownership, so there is always an owner left.
export const keepOwnRole: CollectionBeforeChangeHook = ({ data, originalDoc, req }) => {
  const next = (data as { role?: string }).role;
  const own = req.user && (originalDoc as { id?: unknown } | undefined)?.id === req.user.id;
  if (own && isOwner(originalDoc) && next !== undefined && next !== 'owner') {
    throw new Refused('Another owner has to change your role.');
  }

  return data;
};

export const keepOwnAccount: CollectionBeforeDeleteHook = ({ id, req }) => {
  if (req.user && String(req.user.id) === String(id)) {
    throw new Refused('Another owner has to delete your account.');
  }
};
