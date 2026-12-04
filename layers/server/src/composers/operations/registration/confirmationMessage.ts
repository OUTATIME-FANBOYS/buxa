import type { PlacementLine } from '@buxa/contracts';

/** One sentence per child and session: where they were placed, or the waitlist they joined. Nothing is charged yet. */
export function confirmationMessage(placements: readonly PlacementLine[]): string {
  const lines = placements.map(line => {
    if (line.kind === 'placed') {
      return `${line.childName} is placed in ${line.className} (${line.sessionName}).`;
    }
    if (line.kind === 'waitlisted') {
      return `${line.childName} is on the waitlist for ${line.className} (${line.sessionName}).`;
    }

    return line.message ?? `${line.childName} could not be placed in ${line.sessionName}.`;
  });

  return ['Registration recorded.', ...lines, 'Nothing has been charged: payments come in a later phase.'].join(' ');
}
