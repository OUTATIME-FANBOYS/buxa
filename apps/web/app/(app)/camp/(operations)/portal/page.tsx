import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { instructorPortalOn } from '@buxa/shared/config/features';
import { getHomeData } from '@buxa/server/composers/shared/home/getHomeData';
import { requireSession } from '@buxa/server/shared/session/index';
import { TeacherHome } from '@/components/views/portal';

export const metadata: Metadata = { title: 'Home' };

/** The teacher's home (the instructor view). Off unless BUXA_INSTRUCTOR_PORTAL=on; anyone whose home is not the teacher home sees not found. */
export default async function Page() {
  if (!instructorPortalOn()) {
    notFound();
  }
  const data = await getHomeData(await requireSession());
  if (data?.kind !== 'teacher') {
    notFound();
  }

  return <TeacherHome home={data} />;
}
