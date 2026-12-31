import type { Actor, Role } from '@buxa/domain';
import {
  GATE_CODE_COOLDOWN_SECONDS,
  GATE_CODE_MINUTES,
  GATE_MAX_ATTEMPTS,
  isUuid,
  normaliseGateEmail,
} from '@buxa/domain';
import {
  GATE_CODE_REFUSED,
  GATE_CODE_REQUEST_ANSWER,
  type DeskRequestCodeInput,
  type DeskVerifyInput,
  type GateRequestCodeInput,
  type GateVerifyInput,
} from '@buxa/contracts';
import { assertAllowed } from '../shared/auth/authorize';
import { gateLinkContext, type BadgeCipher } from '../credentials/badgeCipher';
import { badRequest, forbidden, HttpError, notFound } from '../shared/http/errors';
import { enforceRateLimit, RATE_RULES, type RateLimiter, type RateRule } from '../shared/rateLimit/limiter';
import type { Clock } from '../shared/clock';
import { codeHashFor, emailIdentity, gateCode, gateToken, hashGateSecret } from './gateSecrets';
import type { CodePurpose, GateCamp, GateRepository, GateScope } from './GateRepository';
import type { CodeSender } from './codeSender';
import type { DeskVerifyResult, GateService, GateStatus, GateVerifyResult } from './GateService';

interface GateServiceDeps {
  gate: GateRepository;
  /** GATE_PEPPER. Null when it is not configured: every gate call then answers 503. */
  pepper: string | null;
  cipher: BadgeCipher;
  sender: CodeSender;
  limiter: RateLimiter;
  clock: Clock;
  /**
   * Runs work after the reply. A code request looks up and sends this way, so its answer and timing are the same whether or
   * not the email is on file.
   */
  defer?: (task: () => Promise<void>) => void;
}

/** Only the three roles that may work the desk (attendance:record for staff and above). A teacher is refused even with a class. */
const DESK_ROLES: readonly Role[] = ['owner', 'admin', 'staff'];
const isDeskRole = (role: Role): boolean => DESK_ROLES.includes(role);

/** The device token cookie is a string of 43 characters; anything longer is not one and is never hashed. */
const MAX_TOKEN_LENGTH = 64;

const linkHashOf = (pepper: string, token: string): Buffer => hashGateSecret(pepper, 'link', token);
const tokenHashOf = (pepper: string, token: string): Buffer => hashGateSecret(pepper, 'device', token);

const scopeOf = (actor: Actor): GateScope => ({ orgId: actor.orgId, userId: actor.userId });

/** Without a pepper the gate cannot hash a code safely, so it does not run. Every method says so the same way (503). */
function unavailableGateService(): GateService {
  const unavailable = (): Promise<never> =>
    Promise.reject(new HttpError(503, 'Check-in with a family email is not set up for this deployment.'));

  return {
    campForLink: unavailable,
    requestGateCode: unavailable,
    verifyGate: unavailable,
    gateStatus: unavailable,
    gateCheckIn: unavailable,
    requestDeskCode: unavailable,
    verifyDesk: unavailable,
    listDevices: unavailable,
    revokeDevice: unavailable,
    linkToken: unavailable,
    rotateLink: unavailable,
  };
}

export function createGateService(deps: GateServiceDeps): GateService {
  if (deps.pepper === null) {
    return unavailableGateService();
  }

  return liveGateService({ ...deps, pepper: deps.pepper });
}

function liveGateService(deps: GateServiceDeps & { pepper: string }): GateService {
  const { gate, cipher, sender, limiter, clock, pepper } = deps;
  // A failure after the reply is not the caller's to see.
  const defer = deps.defer ?? ((task: () => Promise<void>) => void task().catch(() => {}));

  /** A link token that is not shaped like one is refused before any database read. */
  const campFor = async (token: string): Promise<GateCamp | null> => {
    if (token.length > MAX_TOKEN_LENGTH || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      return null;
    }

    return (
      (await gate.campForLinkHash(linkHashOf(pepper, token))) ??
      (await gate.sessionLinkForHash(hashGateSecret(pepper, 'kiosk-phone', token)))
    );
  };

  /**
   * Sends a code when the email is on file for this camp and the cool-down allows. Says nothing either way: the caller gives the same
   * answer whatever happens here.
   */
  async function sendCode(scope: GateScope, email: string, purpose: CodePurpose, campName: string): Promise<void> {
    const guardianId = await gate.guardianForEmail(scope, email);
    if (guardianId === null) {
      return;
    }
    const code = gateCode();
    const outcome = await gate.issueCode(scope, {
      guardianId,
      purpose,
      codeHash: codeHashFor(pepper, guardianId, code),
      cooldownSeconds: GATE_CODE_COOLDOWN_SECONDS,
      ttlSeconds: GATE_CODE_MINUTES * 60,
    });
    if (outcome !== 'issued') {
      return;
    }
    await sender.send({ to: email, code, campName, purpose, expiresInMinutes: GATE_CODE_MINUTES });
  }

  /** Checks a code for the email. Returns the guardian and code when it matched, and nothing else. */
  async function checkCode(
    scope: GateScope,
    email: string,
    purpose: CodePurpose,
    code: string,
  ): Promise<{ guardianId: string; codeId: string } | null> {
    const guardianId = await gate.guardianForEmail(scope, email);
    // An unknown email still goes through the same write, against a hash no guardian has, so the audit row is the same.
    const codeHash =
      guardianId === null ? hashGateSecret(pepper, 'code', `none\u0000${code}`) : codeHashFor(pepper, guardianId, code);
    const { outcome, codeId } = await gate.consumeCode(scope, {
      guardianId,
      purpose,
      codeHash,
      maxAttempts: GATE_MAX_ATTEMPTS,
    });
    if (outcome !== 'ok' || guardianId === null || codeId === null) {
      return null;
    }

    return { guardianId, codeId };
  }

  /*
   * The tight limits are per email and address, so someone at one address cannot use up a family's budget; a looser limit per
   * email still bounds the total. The desk, which needs a staff sign-in, has its own budget.
   */
  const limitByEmail = async (tight: RateRule, loose: RateRule, email: string, address: string): Promise<void> => {
    const identity = emailIdentity(pepper, email);
    await enforceRateLimit(limiter, tight, `${identity}\u0000${address}`);
    await enforceRateLimit(limiter, loose, identity);
  };

  const requireDesk = (actor: Actor, action: 'attendance:record'): void => {
    assertAllowed(actor, action);
    if (!isDeskRole(actor.role)) {
      throw forbidden('Only staff at the desk can do this.');
    }
  };

  return {
    campForLink(token) {
      return campFor(token);
    },

    async requestGateCode(input: GateRequestCodeInput, address) {
      const camp = await campFor(input.token);
      if (!camp) {
        throw badRequest('This check-in link is not valid.');
      }
      const email = normaliseGateEmail(input.email);
      await enforceRateLimit(limiter, RATE_RULES.gateCodeByAddress, address);
      await limitByEmail(RATE_RULES.gateCodeByEmailAndAddress, RATE_RULES.gateCodeByEmail, email, address);
      defer(() => sendCode({ orgId: camp.orgId, userId: null }, email, 'gate', camp.name));

      return GATE_CODE_REQUEST_ANSWER;
    },

    async verifyGate(input: GateVerifyInput, address): Promise<GateVerifyResult> {
      const camp = await campFor(input.token);
      if (!camp) {
        return { kind: 'refused', message: GATE_CODE_REFUSED };
      }
      const email = normaliseGateEmail(input.email);
      await enforceRateLimit(limiter, RATE_RULES.gateVerifyByAddress, address);
      await limitByEmail(RATE_RULES.gateVerifyByEmailAndAddress, RATE_RULES.gateVerifyByEmail, email, address);
      const scope: GateScope = { orgId: camp.orgId, userId: null };
      const matched = await checkCode(scope, email, 'gate', input.code);
      if (!matched) {
        return { kind: 'refused', message: GATE_CODE_REFUSED };
      }
      const deviceToken = gateToken();
      const issued = await gate.issueDevice(scope, {
        codeId: matched.codeId,
        guardianId: matched.guardianId,
        tokenHash: tokenHashOf(pepper, deviceToken),
      });
      if (!issued) {
        return { kind: 'refused', message: GATE_CODE_REFUSED };
      }

      return { kind: 'ok', deviceToken, expiresAt: issued.expiresAt };
    },

    async gateStatus({ token, deviceToken }): Promise<GateStatus> {
      const camp = await campFor(token);
      if (!camp) {
        return { kind: 'invalid' };
      }
      const device = await liveDeviceOf(camp, deviceToken);
      if (!device) {
        return { kind: 'no-device', campName: camp.name, sessionName: camp.session?.name ?? null };
      }
      const booked = await gate.childrenForDevice(tokenHashOf(pepper, deviceToken ?? ''));
      const children = camp.session ? booked.filter(child => child.sessionId === camp.session?.id) : booked;

      return {
        kind: 'device',
        campName: camp.name,
        sessionName: camp.session?.name ?? null,
        children,
        expiresAt: device.expiresAt,
      };
    },

    async gateCheckIn({ token, deviceToken, personId, sessionId }) {
      const camp = await campFor(token);
      if (!camp || !isUuid(personId) || !isUuid(sessionId)) {
        return 'refused';
      }
      const device = await liveDeviceOf(camp, deviceToken);
      if (!device) {
        return 'refused';
      }
      if (camp.session && camp.session.id !== sessionId) {
        return 'not_booked';
      }

      return gate.checkInFromDevice(tokenHashOf(pepper, deviceToken ?? ''), { personId, sessionId, at: clock() });
    },

    async requestDeskCode(actor, input: DeskRequestCodeInput) {
      requireDesk(actor, 'attendance:record');
      const email = normaliseGateEmail(input.email);
      await enforceRateLimit(limiter, RATE_RULES.gateCodeByDesk, emailIdentity(pepper, email));
      const camp = await gate.campOf(scopeOf(actor));
      if (camp) {
        defer(() => sendCode(scopeOf(actor), email, 'desk', camp.name));
      }

      return GATE_CODE_REQUEST_ANSWER;
    },

    async verifyDesk(actor, input: DeskVerifyInput): Promise<DeskVerifyResult> {
      requireDesk(actor, 'attendance:record');
      const email = normaliseGateEmail(input.email);
      await enforceRateLimit(limiter, RATE_RULES.gateVerifyByDesk, emailIdentity(pepper, email));
      const scope = scopeOf(actor);
      const matched = await checkCode(scope, email, 'desk', input.code);
      if (!matched) {
        return { kind: 'refused', message: GATE_CODE_REFUSED };
      }
      const children = await gate.childrenForDesk(scope, matched.guardianId);

      return { kind: 'ok', guardianId: matched.guardianId, children };
    },

    listDevices(actor) {
      requireDesk(actor, 'attendance:record');

      return gate.listDevices(scopeOf(actor));
    },

    async revokeDevice(actor, deviceId) {
      requireDesk(actor, 'attendance:record');
      if (!isUuid(deviceId)) {
        throw badRequest('Choose a device from the list.');
      }
      const revoked = await gate.revokeDevice(scopeOf(actor), deviceId, clock());
      if (!revoked) {
        throw notFound('That device is already revoked, or it is not in this camp.');
      }
    },

    async linkToken(actor) {
      assertAllowed(actor, 'org:update');
      const link = await gate.readLink(scopeOf(actor));

      return link ? cipher.open(link.sealed, gateLinkContext(actor.orgId)) : null;
    },

    async rotateLink(actor) {
      assertAllowed(actor, 'org:update');
      const token = gateToken();
      await gate.rotateLink(scopeOf(actor), {
        linkHash: linkHashOf(pepper, token),
        sealed: cipher.seal(token, gateLinkContext(actor.orgId)),
        at: clock(),
      });

      return token;
    },
  };

  /** The device token for this camp, when it is live and belongs to this camp. */
  async function liveDeviceOf(camp: GateCamp, deviceToken: string | undefined) {
    if (!deviceToken || deviceToken.length > MAX_TOKEN_LENGTH) {
      return null;
    }
    const device = await gate.deviceForTokenHash(tokenHashOf(pepper, deviceToken));

    return device && device.orgId === camp.orgId ? device : null;
  }
}
