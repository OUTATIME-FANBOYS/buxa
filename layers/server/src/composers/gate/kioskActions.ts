import 'server-only';
import { KioskCheckInSchema, KioskGrantSchema, KioskIssueSchema, KioskRedeemSchema } from '@buxa/contracts';
import type { ActionOutcome } from '@buxa/shared';
import { getRuntime } from '../../shared/runtime';
import type { GateCheckInOutcome } from '../../gate/GateRepository';
import type { KioskAdmin, KioskCodeResult, KioskRedeemResult, KioskStatus } from '../../gate/KioskService';
import { outcomeOf, parsed, withCampActor } from './gateActions';

/**
 * The server side of the tablet kiosk. The tablet and the phone have no sign-in; the two staff actions need a signed-in camp.
 * The web app's actions (apps/web/actions/kiosk.ts) read the phone's cookie; the tablet's calls never touch one.
 */

export function loadKioskStatus(token: string): Promise<KioskStatus> {
  return getRuntime().services.kiosk.status(token);
}

export async function kioskIssueCodeAction(
  input: unknown,
  deviceToken: string | undefined,
): Promise<ActionOutcome<KioskCodeResult>> {
  const check = parsed(KioskIssueSchema, input);
  if (!check.ok) {
    return { kind: 'invalid', message: check.message };
  }

  return outcomeOf(() => getRuntime().services.kiosk.issueCode({ phoneToken: check.value.token, deviceToken }));
}

export async function kioskRedeemAction(input: unknown, address: string): Promise<ActionOutcome<KioskRedeemResult>> {
  const check = parsed(KioskRedeemSchema, input);
  if (!check.ok) {
    return { kind: 'invalid', message: check.message };
  }

  return outcomeOf(() => getRuntime().services.kiosk.redeem(check.value, address));
}

export async function kioskCheckInAction(input: unknown): Promise<ActionOutcome<GateCheckInOutcome>> {
  const check = parsed(KioskCheckInSchema, input);
  if (!check.ok) {
    return { kind: 'invalid', message: check.message };
  }

  return outcomeOf(() => getRuntime().services.kiosk.checkIn(check.value));
}

export async function kioskCloseAction(input: unknown): Promise<ActionOutcome<null>> {
  const check = parsed(KioskGrantSchema, input);
  if (!check.ok) {
    return { kind: 'invalid', message: check.message };
  }

  return outcomeOf(async () => {
    await getRuntime().services.kiosk.close(check.value);

    return null;
  });
}

export function loadKioskAdmin(): Promise<ActionOutcome<KioskAdmin>> {
  return withCampActor(actor => getRuntime().services.kiosk.admin(actor));
}

export function createKioskLinkAction(sessionId: string): Promise<ActionOutcome<null>> {
  return withCampActor(async actor => {
    await getRuntime().services.kiosk.createLink(actor, sessionId);

    return null;
  });
}

export function revokeKioskLinkAction(linkId: string): Promise<ActionOutcome<null>> {
  return withCampActor(async actor => {
    await getRuntime().services.kiosk.revokeLink(actor, linkId);

    return null;
  });
}
