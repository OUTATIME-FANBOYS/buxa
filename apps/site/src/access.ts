import type { Access } from 'payload';

/** Public content: anyone may read it. */
export const anyone: Access = () => true;

/** Writing needs a signed-in admin user. Every user of this site's CMS is an editor. */
export const signedIn: Access = ({ req }) => Boolean(req.user);
