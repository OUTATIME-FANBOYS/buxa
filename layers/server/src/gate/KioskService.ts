import type { Actor } from '@buxa/domain';
import type { KioskCheckInInput, KioskRedeemInput } from '@buxa/contracts';
import type { KioskChildLine } from '@buxa/shared';
import type { GateCheckInOutcome } from './GateRepository';

/** What the tablet's page shows: an unusable link, or the kiosk with the token for its QR code. */
export type KioskStatus =
  { kind: 'invalid' } | { kind: 'open'; campName: string; sessionName: string; phoneToken: string };

export type KioskCodeResult = { kind: 'ok'; code: string; seconds: number } | { kind: 'refused'; message: string };

/** A matched code gives the grant for this one check-in (kept in the page's memory) and the family's children. */
export type KioskRedeemResult =
  { kind: 'ok'; grant: string; children: KioskChildLine[] } | { kind: 'refused'; message: string };

/** The check-in tab's view: the sessions a link can be made for, and the links that work now. */
export interface KioskAdmin {
  sessions: { id: string; name: string }[];
  links: { linkId: string; sessionId: string; sessionName: string; token: string; createdAt: Date }[];
}

/** The tablet check-in kiosk (docs/phases/04-seats-rosters.md, "Tablet kiosk"). Check-in only. */
export interface KioskService {
  status(token: string): Promise<KioskStatus>;
  /** A confirmed phone asks for a 4-digit code, on the page the kiosk's QR code opens. */
  issueCode(input: { phoneToken: string; deviceToken: string | undefined }): Promise<KioskCodeResult>;
  redeem(input: KioskRedeemInput, address: string): Promise<KioskRedeemResult>;
  checkIn(input: KioskCheckInInput): Promise<GateCheckInOutcome>;
  close(input: { token: string; grant: string }): Promise<void>;
  admin(actor: Actor): Promise<KioskAdmin>;
  /** Makes or replaces the session's link. */
  createLink(actor: Actor, sessionId: string): Promise<void>;
  revokeLink(actor: Actor, linkId: string): Promise<void>;
}
