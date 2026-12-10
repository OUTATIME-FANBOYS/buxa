'use client';

import { useRouter } from 'next/navigation';
import { sessionPath } from '@/config/routes';
import { Segmented } from '@/components/elements';
import { ENROLMENT_FILTER_LABELS, ENROLMENT_FILTERS, type EnrolmentFilter } from './enrolmentRows';

/**
 * The enrolments panel's filter, drawn with the same segmented control as the session's tabs. Choosing one keeps the class open and
 * pushes `&filter=`, so the view survives a refresh and can be linked.
 */
export function EnrolmentFilterTabs({
  sessionId,
  classAnchorId,
  filter,
  counts,
}: {
  sessionId: string;
  classAnchorId: string;
  filter: EnrolmentFilter;
  counts: Record<EnrolmentFilter, number>;
}) {
  const router = useRouter();

  return (
    <Segmented<EnrolmentFilter>
      label="Filter campers"
      value={filter}
      options={ENROLMENT_FILTERS.map(f => ({ value: f, label: `${ENROLMENT_FILTER_LABELS[f]} ${counts[f]}` }))}
      onChange={f =>
        router.push(`${sessionPath(sessionId)}?class=${encodeURIComponent(classAnchorId)}&filter=${f}#enrolments`)
      }
    />
  );
}
