import config from '@payload-config';
import { getPayload } from 'payload';

import { landingSeed } from '../src/seed/landing';
import { pricingSeed } from '../src/seed/pricing';

/** Fills both pages with placeholder copy. It overwrites whatever those two globals hold now. */
const payload = await getPayload({ config });
await payload.updateGlobal({ slug: 'landing', data: landingSeed });
await payload.updateGlobal({ slug: 'pricing', data: pricingSeed });
payload.logger.info('Seeded the landing and pricing pages.');
await payload.destroy();
process.exit(0);
