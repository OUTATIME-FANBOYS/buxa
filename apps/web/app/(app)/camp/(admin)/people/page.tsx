import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { SEARCH_COOKIES, withSearch } from '@/config/search';
import { PeopleList } from '@/components/views/people';

export const metadata: Metadata = { title: 'People' };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <PeopleList searchParams={withSearch(await searchParams, (await cookies()).get(SEARCH_COOKIES.people)?.value)} />
  );
}
