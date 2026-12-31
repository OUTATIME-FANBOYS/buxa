import { isUuid, KIOSK_CODE_SECONDS, type Actor } from '@buxa/domain';
import { KIOSK_CODE_REFUSED, KIOSK_LOCKED } from '@buxa/contracts';
import { assertAllowed } from '../shared/auth/authorize';
import { kioskLinkContext, type BadgeCipher } from '../credentials/badgeCipher';
import { badRequest, forbidden, HttpError, notFound } from '../shared/http/errors';
import { enforceRateLimit, rateKey, RATE_RULES, type RateLimiter } from '../shared/rateLimit/limiter';
import type { Clock } from '../shared/clock';
import { gateToken, hashGateSecret, kioskCode, kioskPhoneToken } from './gateSecrets';
import type { GateScope } from './GateRepository';
import type { KioskRepository } from './KioskRepository';
import type { KioskService } from './KioskService';

interface KioskServiceDeps {
  kiosk: KioskRepository;
  /** GATE_PEPPER. Null when it is not configured: every call then answers 503. */
  pepper: string | null;
  cipher: BadgeCipher;
  limiter: RateLimiter;
  clock: Clock;
}

/** Another code of the same link may be live, so a new one is tried this many times. */
const CODE_ATTEMPTS = 10;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const PHONE_REFUSED = 'This phone cannot get a code. Scan the kiosk’s QR code again.';
const NOTHING_TO_CHECK_IN = 'No children are booked into this session today.';

export function createKioskService(deps: KioskServiceDeps): KioskService {
  const { kiosk, cipher, limiter, clock } = deps;
  const needPepper = (): string => {
    if (deps.pepper === null) {
      throw new HttpError(503, 'The check-in kiosk is not set up for this deployment.');
    }

    return deps.pepper;
  };
  const hashes = (token: string, grant: string) => {
    const pepper = needPepper();

    return [hashGateSecret(pepper, 'kiosk', token), hashGateSecret(pepper, 'kiosk-grant', grant)] as const;
  };

  /** Staff, admins and owners. A teacher, viewer or volunteer is refused. */
  const staffScope = (actor: Actor): GateScope => {
    assertAllowed(actor, 'attendance:record');
    if (actor.role !== 'owner' && actor.role !== 'admin' && actor.role !== 'staff') {
      throw forbidden('Only staff can manage kiosk links.');
    }

    return { orgId: actor.orgId, userId: actor.userId };
  };

  const linkFor = async (token: string) =>
    TOKEN.test(token) ? kiosk.linkForHash(hashGateSecret(needPepper(), 'kiosk', token)) : null;

  return {
    async status(token) {
      const link = await linkFor(token);

      return link
        ? {
            kind: 'open',
            campName: link.campName,
            sessionName: link.sessionName,
            phoneToken: kioskPhoneToken(needPepper(), token),
          }
        : { kind: 'invalid' };
    },

    async issueCode({ phoneToken, deviceToken }) {
      const pepper = needPepper();
      if (!TOKEN.test(phoneToken) || !deviceToken || !TOKEN.test(deviceToken)) {
        return { kind: 'refused', message: PHONE_REFUSED };
      }
      const deviceHash = hashGateSecret(pepper, 'device', deviceToken);
      await enforceRateLimit(limiter, RATE_RULES.kioskCodeByDevice, deviceHash.toString('hex'));
      // The code is hashed with the link's QR token, so it checks only on that link's tablet (which derives the same token).
      for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
        const code = kioskCode();
        const outcome = await kiosk.issueCode({
          phoneHash: hashGateSecret(pepper, 'kiosk-phone', phoneToken),
          deviceHash,
          codeHash: hashGateSecret(pepper, 'kiosk-code', `${phoneToken}\u0000${code}`),
          ttlSeconds: KIOSK_CODE_SECONDS,
        });
        if (outcome === 'issued') {
          return { kind: 'ok', code, seconds: KIOSK_CODE_SECONDS };
        }
        if (outcome !== 'collision') {
          return { kind: 'refused', message: outcome === 'nothing' ? NOTHING_TO_CHECK_IN : PHONE_REFUSED };
        }
      }

      return { kind: 'refused', message: 'Could not make a code. Try again.' };
    },

    async redeem({ token, code }, address) {
      const pepper = needPepper();
      await enforceRateLimit(limiter, RATE_RULES.kioskEntryByAddress, address);
      const grant = gateToken();
      const [kioskHash, grantHash] = hashes(token, grant);
      const outcome = await kiosk.redeem({
        kioskHash,
        codeHash: hashGateSecret(pepper, 'kiosk-code', `${kioskPhoneToken(pepper, token)}\u0000${code}`),
        grantHash,
        addressKey: rateKey(RATE_RULES.kioskWrongByAddress, address),
      });
      if (outcome !== 'ok') {
        return { kind: 'refused', message: outcome === 'locked' ? KIOSK_LOCKED : KIOSK_CODE_REFUSED };
      }

      return { kind: 'ok', grant, children: await kiosk.children(kioskHash, grantHash) };
    },

    async checkIn({ token, grant, personId }) {
      const [kioskHash, grantHash] = hashes(token, grant);

      return kiosk.checkIn(kioskHash, grantHash, { personId, at: clock() });
    },

    async close({ token, grant }) {
      await kiosk.close(...hashes(token, grant));
    },

    async admin(actor) {
      const scope = staffScope(actor);
      needPepper();
      const [sessions, links] = await Promise.all([kiosk.sessions(scope), kiosk.links(scope)]);
      const open = sessions.filter(s => s.open);
      const names = new Map(open.map(s => [s.id, s.name]));

      return {
        sessions: open.map(({ id, name }) => ({ id, name })),
        links: links.flatMap(link => {
          const sessionName = names.get(link.sessionId);

          return sessionName === undefined
            ? []
            : [
                {
                  linkId: link.linkId,
                  sessionId: link.sessionId,
                  sessionName,
                  token: cipher.open(link.sealed, kioskLinkContext(scope.orgId, link.sessionId)),
                  createdAt: link.createdAt,
                },
              ];
        }),
      };
    },

    async createLink(actor, sessionId) {
      const scope = staffScope(actor);
      const pepper = needPepper();
      if (!isUuid(sessionId)) {
        throw badRequest('Choose a session.');
      }
      const token = gateToken();
      const created = await kiosk.createLink(scope, {
        sessionId,
        kioskHash: hashGateSecret(pepper, 'kiosk', token),
        phoneHash: hashGateSecret(pepper, 'kiosk-phone', kioskPhoneToken(pepper, token)),
        sealed: cipher.seal(token, kioskLinkContext(scope.orgId, sessionId)),
        at: clock(),
      });
      if (!created) {
        throw badRequest('That session has ended or is not live.');
      }
    },

    async revokeLink(actor, linkId) {
      const scope = staffScope(actor);
      if (!isUuid(linkId) || !(await kiosk.revokeLink(scope, linkId, clock()))) {
        throw notFound('That link is already revoked, or it is not in this camp.');
      }
    },
  };
}
