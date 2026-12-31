import type { Metadata } from 'next';
import { WaiversScreen } from '@/components/views/waivers';

export const metadata: Metadata = { title: 'Waivers' };

/** The camp's waiver: publish a new version, and see who signed each one. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ published?: string; error?: string }>;
}) {
  return <WaiversScreen {...await searchParams} />;
}
