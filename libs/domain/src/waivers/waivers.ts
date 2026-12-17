/*
 * Waivers: versioned and immutable (docs/phases/06-comms-extras.md, Decisions 3). Pure rules, no I/O. A waiver version is never edited:
 * a change is a new version with the next number. A signature records the version it was given on, so a later version never changes
 * an earlier signature. The database enforces the same rule (migration 0032); these functions make the rule testable on its own.
 */

/** One published text of a camp's waiver, as stored. `immutable` is always true for a stored version. */
export interface WaiverVersion {
  id: string;
  orgId: string;
  title: string;
  body: string;
  version: number;
  createdAt: string;
  immutable: true;
}

/** What staff write to publish a version. */
export interface WaiverDraft {
  title: string;
  body: string;
}

/** A version before the database gives it an id and a time. */
export interface NewWaiverVersion {
  orgId: string;
  title: string;
  body: string;
  version: number;
}

/** The record of one signature: the version it was given on, the time, and who signed. */
export interface WaiverSignature {
  waiverVersionId: string;
  version: number;
  camperPersonId: string;
  signerPersonId: string;
  signerUserId: string;
  signerName: string;
  signedAt: string;
}

/** Thrown when something tries to change a stored version. The fix is a new version, never an edit. */
export class WaiverImmutableError extends Error {
  constructor(public readonly versionId: string) {
    super(`Waiver version ${versionId} is immutable. Publish a new version instead.`);
    this.name = 'WaiverImmutableError';
  }
}

/** Checks a draft and returns it trimmed. Throws with the first problem found, so the caller can show it. */
export function validateWaiverDraft(draft: WaiverDraft): WaiverDraft {
  const title = draft.title.trim();
  const body = draft.body.trim();
  if (title.length === 0) {
    throw new Error('A waiver needs a title');
  }
  if (body.length === 0) {
    throw new Error('A waiver needs a body');
  }

  return { title, body };
}

/**
 * The next version to publish: one more than the highest already published, or 1 for the first. Does not modify the list it is given.
 */
export function nextWaiverVersion(previous: readonly Pick<WaiverVersion, 'version'>[]): number {
  return previous.reduce((highest, v) => Math.max(highest, v.version), 0) + 1;
}

/**
 * Builds a new version from a draft. It never edits a version in `previous`: the result is a new object with the next number, and the
 * inputs are left as they were.
 */
export function createWaiverVersion(
  previous: readonly WaiverVersion[],
  draft: WaiverDraft,
  orgId: string,
): NewWaiverVersion {
  const { title, body } = validateWaiverDraft(draft);

  return { orgId, title, body, version: nextWaiverVersion(previous) };
}

/** The version a guardian signs now: the highest number, or null when no version is published yet. */
export function currentWaiverVersion(versions: readonly WaiverVersion[]): WaiverVersion | null {
  let current: WaiverVersion | null = null;
  for (const v of versions) {
    if (current === null || v.version > current.version) {
      current = v;
    }
  }

  return current;
}

/**
 * Any attempt to change a stored version is refused. The change belongs in createWaiverVersion, which adds a new version. The
 * database refuses UPDATE and DELETE on the same rows, so this is the same rule seen from the application.
 */
export function editWaiverVersion(version: WaiverVersion): never {
  throw new WaiverImmutableError(version.id);
}

/**
 * The signature record for a signed version. It records the version the signer was given, not the one published later. Throws when
 * the signer's name is empty, because a signature without a name cannot be shown to anyone later.
 */
export function recordWaiverSignature(input: {
  version: Pick<WaiverVersion, 'id' | 'version'>;
  camperPersonId: string;
  signerPersonId: string;
  signerUserId: string;
  signerName: string;
  signedAt: string;
}): WaiverSignature {
  const signerName = input.signerName.trim();
  if (signerName.length === 0) {
    throw new Error('A signature needs the signer name');
  }

  return {
    waiverVersionId: input.version.id,
    version: input.version.version,
    camperPersonId: input.camperPersonId,
    signerPersonId: input.signerPersonId,
    signerUserId: input.signerUserId,
    signerName,
    signedAt: input.signedAt,
  };
}
