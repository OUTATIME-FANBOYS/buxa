import config from '@payload-config';
import type { Metadata } from 'next';
import { getPayload } from 'payload';

import { PricingPage } from '@/components/pricing/PricingPage';

// Read from the CMS on each request, so an edit at /admin shows on the next reload.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Pricing' };

export default async function Page() {
  const payload = await getPayload({ config });
  const content = await payload.findGlobal({ slug: 'pricing', overrideAccess: false });

  return <PricingPage content={content} />;
}
