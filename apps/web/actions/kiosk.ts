'use server';

import { cookies, headers } from 'next/headers';
import {
  createKioskLinkAction,
  kioskCheckInAction,
  kioskCloseAction,
  kioskIssueCodeAction,
  kioskRedeemAction,
  revokeKioskLinkAction,
} from '@buxa/server/composers/index.server';
import { clientAddress } from '@buxa/server/shared/rateLimit/limiter';
import { GATE_DEVICE_COOKIE, type ActionOutcome, type CodeCheckReply, type KioskChildLine } from '@buxa/shared';

// Server action wrappers for the tablet kiosk. None of the tablet's actions reads or writes a cookie.

/** On a parent's phone: a 4-digit code for the kiosk, proved by the phone's device cookie. */
export async function issueKioskCode(token: string): Promise<CodeCheckReply<{ code: string; seconds: number }>> {
  const deviceToken = (await cookies()).get(GATE_DEVICE_COOKIE)?.value;
  const outcome = await kioskIssueCodeAction({ token }, deviceToken);
  if (outcome.kind !== 'ok') {
    return { kind: 'refused', message: outcome.message };
  }
  if (outcome.value.kind !== 'ok') {
    return { kind: 'refused', message: outcome.value.message };
  }

  return { kind: 'ok', value: { code: outcome.value.code, seconds: outcome.value.seconds } };
}

export async function redeemKioskCode(
  token: string,
  code: string,
): Promise<CodeCheckReply<{ grant: string; children: KioskChildLine[] }>> {
  const outcome = await kioskRedeemAction({ token, code }, clientAddress(await headers()));
  if (outcome.kind !== 'ok') {
    return { kind: 'refused', message: outcome.message };
  }
  if (outcome.value.kind !== 'ok') {
    return { kind: 'refused', message: outcome.value.message };
  }

  return { kind: 'ok', value: { grant: outcome.value.grant, children: outcome.value.children } };
}

export async function checkInAtKiosk(token: string, grant: string, personId: string) {
  return kioskCheckInAction({ token, grant, personId });
}

export async function closeKiosk(token: string, grant: string): Promise<void> {
  await kioskCloseAction({ token, grant });
}

export async function createKioskLink(sessionId: string): Promise<ActionOutcome<null>> {
  return createKioskLinkAction(sessionId);
}

export async function revokeKioskLink(linkId: string): Promise<ActionOutcome<null>> {
  return revokeKioskLinkAction(linkId);
}
