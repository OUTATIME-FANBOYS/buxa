import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CollectionConfig } from 'payload';

import { anyone, signedIn } from '../access';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/** Uploaded images, stored on local disk. Mock data only: no real people. */
export const Media: CollectionConfig = {
  slug: 'media',
  access: { read: anyone, create: signedIn, update: signedIn, delete: signedIn },
  upload: {
    staticDir: path.resolve(dirname, '../../media'),
    mimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
  },
  fields: [{ name: 'alt', type: 'text', required: true }],
};
