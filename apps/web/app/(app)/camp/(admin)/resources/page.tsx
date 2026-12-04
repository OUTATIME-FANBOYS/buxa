import type { Metadata } from 'next';
import { PoolsScreen } from '@/components/views/scheduling';

export const metadata: Metadata = { title: 'Resources' };

/** Resources: the pools of units the camp books. The screen checks scheduling:manage (owner and admin). */
export default function Page() {
  return <PoolsScreen />;
}
