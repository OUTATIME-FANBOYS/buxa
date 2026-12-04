import type { Metadata } from 'next';
import { RulesScreen } from '@/components/views/scheduling';

export const metadata: Metadata = { title: 'Camp rules' };

/** Camp rules: working hours, rest and opening hours. The screen checks scheduling:manage (owner and admin). */
export default function Page() {
  return <RulesScreen />;
}
