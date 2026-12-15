/*
 * What the place dialog reads from the preview: for each chosen person, the first check their placement failed (or ok), with the
 * words to show. The server decides every check; the dialog only shows them. Plain data, so it crosses the server action boundary.
 */

/** The check a refusal belongs to: age, space in the group, the staff ratio, the room, or anything else (for example a person who
 * cannot be placed). `ok` when the placement would be allowed. */
export type PlacementCheckKind = 'ok' | 'age' | 'space' | 'ratio' | 'room' | 'other';

export interface PlacementCheck {
  personId: string;
  name: string;
  kind: PlacementCheckKind;
  /** The sentence for a refusal (empty when ok). */
  message: string;
}

export type PlacementPreviewState =
  | {
      ok: true;
      /** The groups whose age range fits every camper chosen (all groups when no camper is chosen). */
      fitGroupIds: string[];
      /** True for an admin or owner: they may place a ratio refusal with a reason. */
      canOverride: boolean;
      /** The checks for the chosen group and room, or null until both are chosen. */
      checks: PlacementCheck[] | null;
    }
  | { ok: false; message: string };
