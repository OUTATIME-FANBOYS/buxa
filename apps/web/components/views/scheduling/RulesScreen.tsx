import { notFound } from 'next/navigation';
import { can } from '@buxa/domain';
import { campClock, campContext, loadPools, loadRules } from '@buxa/server/composers/index.server';
import { PageHeader } from '@/components/components';
import { AddRuleButton, RulesList } from '@/components/components/scheduling';
import { toRuleRows } from './ruleRows';

/**
 * Camp rules: working hours, rest and opening hours. Owners and admins set them; staff cannot see this page. Every booking is checked
 * against the rules when it is saved.
 */
export async function RulesScreen() {
  const { actor } = await campContext();
  if (!can(actor, 'scheduling:manage')) {
    notFound();
  }
  const [{ timeZone }, pools, records] = await Promise.all([campClock(actor), loadPools(actor), loadRules(actor)]);
  const poolName = (id: string): string => pools.find(pool => pool.id === id)?.name ?? 'Unknown resource';

  return (
    <div className="page">
      <PageHeader
        title="Camp rules"
        subtitle="Rules the camp sets. Each booking is checked against them when it is saved."
        actions={<AddRuleButton pools={pools} timeZone={timeZone} />}
      />
      <RulesList rules={toRuleRows(records, poolName, timeZone)} pools={pools} timeZone={timeZone} />
    </div>
  );
}
