/*
 * The tabs on the check-in page. The URL names the open one in `?tab=` (for example `?tab=family`), so refresh and back keep it.
 * Scan or find is first and the default: scanning a badge is the main way to check someone in. The check-in link is not on the
 * page yet; it comes in a later phase.
 */
export const CHECK_IN_TABS = ['scan', 'family'] as const;
export type CheckInTab = (typeof CHECK_IN_TABS)[number];

export const CHECK_IN_TAB_LABELS: Record<CheckInTab, string> = {
  scan: 'Scan or find',
  family: 'Family by email or phone',
};

/** The tab the URL asks for, when it is one of the tabs; anything else (missing, unknown, repeated) is Scan or find. */
export function resolveCheckInTab(requested: string | string[] | undefined): CheckInTab {
  if (typeof requested !== 'string') {
    return 'scan';
  }

  return CHECK_IN_TABS.find(tab => tab === requested) ?? 'scan';
}
