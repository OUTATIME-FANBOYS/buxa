import type { Metadata } from 'next';
import { ClassRegisterPage } from '@/components/views/classes';

export const metadata: Metadata = { title: 'Class register' };

/** The register for one class day. Anyone who may not mark it sees not found (the view decides). */
export default async function Page({ params }: { params: Promise<{ meetingId: string }> }) {
  const { meetingId } = await params;

  return <ClassRegisterPage meetingId={meetingId} />;
}
