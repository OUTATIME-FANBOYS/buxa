import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { SEARCH_COOKIES, withSearch } from '@/config/search';
import { OnSiteScreen } from '@/components/views/attendance';

export const metadata: Metadata = { title: 'On site' };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <OnSiteScreen searchParams={withSearch(await searchParams, (await cookies()).get(SEARCH_COOKIES.onSite)?.value)} />
  );
}
