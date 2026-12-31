import type { SealedToken } from '../credentials/badgeCipher';
import type { KioskChildLine } from '@buxa/shared';
import type { GateCheckInOutcome, GateScope } from './GateRepository';

/** A kiosk link that works, as its tablet sees it. */
export interface KioskLink {
  linkId: string;
  orgId: string;
  campName: string;
  sessionId: string;
  sessionName: string;
}

/** A live link as staff see it, with the sealed copy of the tablet's token so it can be shown again. */
export interface KioskLinkRow {
  linkId: string;
  sessionId: string;
  createdAt: Date;
  sealed: SealedToken;
}

export type KioskIssueOutcome = 'issued' | 'collision' | 'nothing' | 'refused';
export type KioskRedeemOutcome = 'ok' | 'wrong' | 'locked' | 'refused';

/** A session a kiosk link can be made for: live and not ended, in camp time. */
export interface KioskSession {
  id: string;
  name: string;
  /** False once the session has ended: an old link for it no longer works. */
  open: boolean;
}

/**
 * Storage for the tablet kiosk. Postgres only: the codes, their limits and the grants are enforced by the definer functions of
 * migration 0012, and the staff methods by row-level security.
 */
export interface KioskRepository {
  /** The working link for the hash of a tablet token. */
  linkForHash(kioskHash: Buffer): Promise<KioskLink | null>;
  issueCode(input: {
    phoneHash: Buffer;
    deviceHash: Buffer;
    codeHash: Buffer;
    ttlSeconds: number;
  }): Promise<KioskIssueOutcome>;
  redeem(input: {
    kioskHash: Buffer;
    codeHash: Buffer;
    grantHash: Buffer;
    addressKey: string;
  }): Promise<KioskRedeemOutcome>;
  children(kioskHash: Buffer, grantHash: Buffer): Promise<KioskChildLine[]>;
  checkIn(kioskHash: Buffer, grantHash: Buffer, input: { personId: string; at: Date }): Promise<GateCheckInOutcome>;
  close(kioskHash: Buffer, grantHash: Buffer): Promise<void>;

  /** The camp's live sessions, each with whether it is still running or ahead. Staff. */
  sessions(scope: GateScope): Promise<KioskSession[]>;
  /** The links that are not revoked. Staff. */
  links(scope: GateScope): Promise<KioskLinkRow[]>;
  /** Makes the session's link, revoking the one it replaces, and audits both. False when the session takes no link. */
  createLink(
    scope: GateScope,
    input: { sessionId: string; kioskHash: Buffer; phoneHash: Buffer; sealed: SealedToken; at: Date },
  ): Promise<boolean>;
  /** Revokes a link and audits it. False when it is not a live link of the camp. */
  revokeLink(scope: GateScope, linkId: string, at: Date): Promise<boolean>;
}
