import type { CollectionConfig } from 'payload';

import { keepOwnAccount, keepOwnRole, ownerField, ownersOnly, refusePublicCreate, selfOrOwner } from '../userRules';

/** CMS users. They are separate from the Buxa app's accounts. The first owner is made by `npm run seed:owner`. */
export const Users: CollectionConfig = {
  slug: 'users',
  auth: {
    cookies: { secure: process.env.NODE_ENV === 'production', sameSite: 'Strict' },
  },
  admin: { useAsTitle: 'email' },
  access: { create: ownersOnly, read: selfOrOwner, update: selfOrOwner, delete: ownersOnly, unlock: ownersOnly },
  hooks: {
    beforeOperation: [refusePublicCreate],
    beforeChange: [keepOwnRole],
    beforeDelete: [keepOwnAccount],
  },
  fields: [
    {
      name: 'role',
      type: 'select',
      required: true,
      defaultValue: 'editor',
      options: ['owner', 'editor'],
      saveToJWT: true,
      access: { create: ownerField, update: ownerField },
    },
  ],
};
