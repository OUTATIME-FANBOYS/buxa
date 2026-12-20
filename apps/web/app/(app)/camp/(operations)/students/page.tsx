import type { Metadata } from 'next';
import { MyStudents } from '@/components/views/classes';

export const metadata: Metadata = { title: 'Students' };

/** The students in a teacher's classes (needs the check-in option). Anyone else who opens this address sees not found (the view decides). */
export default function Page() {
  return <MyStudents />;
}
