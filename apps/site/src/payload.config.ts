import { postgresAdapter } from '@payloadcms/db-postgres';
import path from 'node:path';
import { buildConfig } from 'payload';
import { fileURLToPath } from 'node:url';

import { Media } from './collections/Media';
import { Users } from './collections/Users';
import { Landing } from './globals/Landing';
import { Pricing } from './globals/Pricing';

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: { baseDir: dirname },
  },
  collections: [Users, Media],
  globals: [Landing, Pricing],
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts') },
  db: postgresAdapter({ pool: { connectionString: process.env.DATABASE_URL || '' } }),
  graphQL: { disable: true },
  telemetry: false,
});
