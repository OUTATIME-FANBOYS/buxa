/** What a person still needs before they can open a camp's family portal. An empty list means they can. */

export const FAMILY_GAPS = ['sign-in', 'guardian-mark', 'child'] as const;
export type FamilyGap = (typeof FAMILY_GAPS)[number];

export const FAMILY_GAP_LABEL: Record<FamilyGap, string> = {
  'sign-in': 'a family sign-in',
  'guardian-mark': 'to be marked guardian in a household',
  child: 'a child in their household',
};

/**
 * The portal's rule (buxa_guardian_camps_v2): a linked login, the guardian mark in a household, and a child in that household.
 * The child is only asked for once the mark is there, because it is that household's child that counts.
 */
export function familyGaps(facts: { signIn: boolean; guardianMark: boolean; child: boolean }): FamilyGap[] {
  const gaps: FamilyGap[] = facts.signIn ? [] : ['sign-in'];
  if (!facts.guardianMark) {
    gaps.push('guardian-mark');
  } else if (!facts.child) {
    gaps.push('child');
  }

  return gaps;
}
