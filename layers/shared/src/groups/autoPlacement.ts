/*
 * What the auto-place dialog reads: one row per unplaced camper, with the group and room the planner suggested, and whether the
 * server's dry run allows it. Plain data, so it crosses the server action boundary. The server decides `ready`; the dialog only shows it.
 */

export interface AutoPlacementRow {
  personId: string;
  name: string;
  groupId: string | null;
  groupName: string | null;
  roomId: string | null;
  roomName: string | null;
  /** True when the suggested group and room pass every check on the server, so the dialog may place this camper. */
  ready: boolean;
  /** Why the camper is not ready (empty when ready). */
  message: string;
  /** The reason as a code, so the dialog can group campers who share it. Null when ready. */
  reason: AutoPlaceReason | null;
}

/**
 * Why a camper cannot be auto-placed yet: no group takes their age, no group or room has space, or a check on the suggested pairing
 * failed (the same kinds the Place dialog checks, plus "other").
 */
export type AutoPlaceReason = 'no-group' | 'no-room' | 'age' | 'space' | 'ratio' | 'room' | 'other';

export type AutoPlacementState = { ok: true; rows: AutoPlacementRow[] } | { ok: false; message: string };

/** The result of placing the ready rows. `placed` and `refused` are the names, so the dialog can say which people were not placed. */
export interface AutoPlaceResult {
  ok: boolean;
  message: string;
  placed: number;
  refused: string[];
}
