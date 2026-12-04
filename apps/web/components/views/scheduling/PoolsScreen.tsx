import { notFound } from 'next/navigation';
import { can } from '@buxa/domain';
import { campContext, loadPools } from '@buxa/server/composers/index.server';
import { PageHeader } from '@/components/components';
import { AddPoolButton, PoolsTable } from '@/components/components/scheduling';

/**
 * Resources: the pools of units the camp books (canoes, rooms, kiln slots). Only owners and admins may change them, so anyone else
 * is answered not-found, as the page would not exist for them.
 */
export async function PoolsScreen() {
  const { actor } = await campContext();
  if (!can(actor, 'scheduling:manage')) {
    notFound();
  }
  const pools = await loadPools(actor);

  return (
    <div className="page">
      <PageHeader
        title="Resources"
        subtitle="Things that can clash, and how many units of each the camp has."
        actions={<AddPoolButton />}
      />
      <PoolsTable pools={pools} />
    </div>
  );
}
