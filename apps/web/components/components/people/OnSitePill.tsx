import { Pill } from '@/components/elements';
import { ON_SITE_DISPLAY } from '@buxa/shared';

/** Checked in and not yet out. Renders nothing otherwise, so "not on site" is never a visible marker. */
export function OnSitePill({ onSite }: { onSite: boolean | null }) {
  return onSite ? <Pill tone={ON_SITE_DISPLAY.tone}>{ON_SITE_DISPLAY.label}</Pill> : null;
}
