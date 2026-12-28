import type { Metadata } from 'next';
import { OnSiteScreen } from '@/components/views/attendance';

export const metadata: Metadata = { title: 'On site' };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <OnSiteScreen searchParams={await searchParams} />;
}
