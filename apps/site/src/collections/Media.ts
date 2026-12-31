import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CollectionConfig } from 'payload';

import { anyone, signedIn } from '../access';
import { stripMetadata } from '../uploads/stripMetadata';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/** Uploaded images, stored on local disk and public. No real people, and above all no children. Metadata is removed. */
export const Media: CollectionConfig = {
  slug: 'media',
  access: { read: anyone, create: signedIn, update: signedIn, delete: signedIn },
  upload: {
    staticDir: path.resolve(dirname, '../../media'),
    mimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
    pasteURL: false,
  },
  admin: { description: 'Public to anyone. Never upload photos or documents of real children.' },
  hooks: {
    beforeOperation: [
      ({ req }) => {
        if (req.file) {
          req.file.data = stripMetadata(req.file.data);
          req.file.size = req.file.data.length;
        }
      },
    ],
  },
  fields: [{ name: 'alt', type: 'text', required: true }],
};
