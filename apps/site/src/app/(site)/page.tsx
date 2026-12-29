import config from '@payload-config';
import { getPayload } from 'payload';

import { LandingPage } from '@/components/landing/LandingPage';

// Read from the CMS on each request, so an edit at /admin shows on the next reload.
export const dynamic = 'force-dynamic';

export default async function Page() {
  const payload = await getPayload({ config });
  const content = await payload.findGlobal({ slug: 'landing', overrideAccess: false });

  return <LandingPage content={content} />;
}
