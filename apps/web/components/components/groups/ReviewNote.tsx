import type { ReactNode } from 'react';
import { Pill } from '@/components/elements';

/**
 * A callout for someone who needs a person's decision: a "Needs review" tag, the person, and the reason in plain words. The reason
 * comes from the server or the rules, so the note states it rather than guessing. Used in the auto-place preview; any dialog that
 * leaves someone unplaced can use it.
 */
export function ReviewNote({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="review-note" role="note">
      <div className="review-note__head">
        <Pill tone="warn">Needs review</Pill>
        <strong>{name} isn&apos;t placed</strong>
      </div>
      <p className="review-note__body">{children}</p>
    </div>
  );
}
