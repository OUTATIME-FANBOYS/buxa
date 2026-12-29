import type { CollectionConfig } from 'payload';

/** CMS editors. They are separate from the Buxa app's accounts. The first one is created at /admin. */
export const Users: CollectionConfig = {
  slug: 'users',
  auth: true,
  admin: { useAsTitle: 'email' },
  fields: [],
};
