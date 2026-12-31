import config from '@payload-config';
import { getPayload } from 'payload';

/**
 * Makes the CMS owner named by OWNER_EMAIL, with OWNER_PASSWORD, or raises that existing user to owner (their password is left
 * alone). Run it before the site is reachable.
 */
const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
const password = process.env.OWNER_PASSWORD ?? '';
if (!email || password.length < 12) {
  console.error('Set OWNER_EMAIL, and OWNER_PASSWORD of 12 characters or more.');
  process.exit(1);
}

const payload = await getPayload({ config });
const { docs } = await payload.find({ collection: 'users', where: { email: { equals: email } }, limit: 1 });
if (docs[0]) {
  await payload.update({ collection: 'users', id: docs[0].id, data: { role: 'owner' } });
  payload.logger.info('The user is now an owner.');
} else {
  await payload.create({
    collection: 'users',
    data: { email, password, role: 'owner' },
    context: { seedOwner: true },
  });
  payload.logger.info('Created the owner.');
}
await payload.destroy();
process.exit(0);
