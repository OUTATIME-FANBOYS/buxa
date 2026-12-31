import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { tooManyRequests } from '../http/errors';
import { settle } from '@buxa/domain';

/**
 * Fixed-window rate limits. Every limit is a rule (its name, how many hits, how long the window is) applied to one identity: a
 * user id or a client address. The Postgres limiter keeps its counts in the database, so every serverless instance shares them.
 */
export interface RateRule {
  readonly name: string;
  readonly limit: number;
  readonly windowSeconds: number;
}
export interface RateDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}
export interface RateLimiter {
  hit(rule: RateRule, identity: string): Promise<RateDecision>;
}

/** The limits the app uses. They are documented in docs/security.md (section 2): change both together. */
export const RATE_RULES = {
  /** Starting a camp, from the API or the sign-in form. One budget per person, shared by both paths. */
  createCamp: { name: 'camp.create', limit: 10, windowSeconds: 3600 },
  /** Badge scans by one staff member. A busy gate scans a person every few seconds, so this allows a scan every half second. */
  scanCode: { name: 'attendance.scan', limit: 120, windowSeconds: 60 },
  /** The readiness probe, per client address. It only counts when the cached check has expired (see app/ready/route.ts). */
  readyByAddress: { name: 'ready.address', limit: 30, windowSeconds: 60 },
  /**
   * Password sign-ins. The tight limit is per email and address together, so someone else's wrong guesses do not lock a person
   * out; the looser ones bound guessing one email from many addresses, and many emails from one.
   */
  signInByEmailAndAddress: { name: 'auth.signin.pair', limit: 10, windowSeconds: 600 },
  signInByEmail: { name: 'auth.signin.email', limit: 50, windowSeconds: 3600 },
  signInByAddress: { name: 'auth.signin.address', limit: 60, windowSeconds: 600 },
  signUpByAddress: { name: 'auth.signup.address', limit: 10, windowSeconds: 3600 },
  signUpByEmail: { name: 'auth.signup.email', limit: 5, windowSeconds: 3600 },
  /** Password reset emails asked for. */
  resetByAddress: { name: 'auth.reset.address', limit: 10, windowSeconds: 3600 },
  resetByEmail: { name: 'auth.reset.email', limit: 3, windowSeconds: 3600 },
  /** Links from a password or confirmation email, followed from one address. */
  emailLinkByAddress: { name: 'auth.link.address', limit: 20, windowSeconds: 600 },
  /** Changes of one person's password, right or wrong current password. */
  passwordChangeByUser: { name: 'auth.password.user', limit: 5, windowSeconds: 600 },
  /** Second-factor code entries by one person. */
  twoStepByUser: { name: 'auth.twostep.user', limit: 10, windowSeconds: 600 },
  /** Check-in codes asked for from one client address (the gate). */
  gateCodeByAddress: { name: 'gate.code.address', limit: 20, windowSeconds: 600 },
  /** Check-in codes asked for by one email from one address, on file or not. Keyed by a peppered hash of the email. */
  gateCodeByEmailAndAddress: { name: 'gate.code.email-address', limit: 5, windowSeconds: 3600 },
  /** The same from every address together: looser, so one address cannot use up a family's budget. */
  gateCodeByEmail: { name: 'gate.code.email', limit: 20, windowSeconds: 3600 },
  /** Codes the desk asks for, for one email. Staff only, so it has its own budget. */
  gateCodeByDesk: { name: 'gate.code.desk', limit: 10, windowSeconds: 3600 },
  /** Code entries from one client address. */
  gateVerifyByAddress: { name: 'gate.verify.address', limit: 30, windowSeconds: 600 },
  /** Code entries for one email from one address: under the five wrong tries that void a code. */
  gateVerifyByEmailAndAddress: { name: 'gate.verify.email-address', limit: 4, windowSeconds: 600 },
  /** Code entries for one email from every address together. */
  gateVerifyByEmail: { name: 'gate.verify.email', limit: 20, windowSeconds: 600 },
  /** Code entries at the desk for one email. */
  gateVerifyByDesk: { name: 'gate.verify.desk', limit: 20, windowSeconds: 600 },
  /** Kiosk codes asked for by one confirmed phone. */
  kioskCodeByDevice: { name: 'kiosk.code.device', limit: 10, windowSeconds: 600 },
  /** Every kiosk code entry from one address, right or wrong. Only bounds flooding: wrong entries have their own, tighter limits. */
  kioskEntryByAddress: { name: 'kiosk.entry.address', limit: 60, windowSeconds: 600 },
  /** Wrong kiosk codes from one address. Counted and enforced by buxa_kiosk_redeem_v1, which holds the same numbers. */
  kioskWrongByAddress: { name: 'kiosk.wrong.address', limit: 10, windowSeconds: 600 },
  /** Questions to the assistant from one person. Each one may call a paid model. */
  assistantAskByUser: { name: 'assistant.ask.user', limit: 30, windowSeconds: 600 },
} as const satisfies Record<string, RateRule>;

/** The table key: a hash, so no user id or address is stored in the clear. */
export const rateKey = (rule: RateRule, identity: string): string =>
  createHash('sha256').update(`${rule.name}\u0000${identity}`).digest('hex');

/** Counts hits in the `rate_limits` table through rate_limit_hit(). The database clock decides the window. */
export function createPgRateLimiter(pool: Pool): RateLimiter {
  return {
    async hit(rule, identity) {
      const { rows } = await pool.query<{ allowed: boolean; remaining: number; retry_after_seconds: number }>(
        'SELECT allowed, remaining, retry_after_seconds FROM rate_limit_hit($1, $2, $3)',
        [rateKey(rule, identity), rule.limit, rule.windowSeconds],
      );
      const row = rows[0];

      return { allowed: row.allowed, remaining: row.remaining, retryAfterSeconds: row.retry_after_seconds };
    },
  };
}

/** The same rules held in this process's memory. For tests, and for code that runs without a database. Not shared between instances. */
export function createMemoryRateLimiter(now: () => number = Date.now): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();

  return {
    hit(rule, identity) {
      return settle(() => {
        const key = rateKey(rule, identity);
        const time = now();
        const span = rule.windowSeconds * 1000;
        const previous = windows.get(key);
        const current = previous && time - previous.start < span ? previous : { start: time, count: 0 };
        current.count += 1;
        windows.set(key, current);
        const retryAfterSeconds = Math.max(Math.ceil((current.start + span - time) / 1000), 1);

        return {
          allowed: current.count <= rule.limit,
          remaining: Math.max(rule.limit - current.count, 0),
          retryAfterSeconds,
        };
      });
    },
  };
}

/** Throws a 429 the client can show when the rule is used up. Call it before the work it guards. */
export async function enforceRateLimit(limiter: RateLimiter, rule: RateRule, identity: string): Promise<void> {
  const decision = await limiter.hit(rule, identity);
  if (decision.allowed) {
    return;
  }
  throw tooManyRequests(
    decision.retryAfterSeconds,
    `Too many requests. Try again in ${howLong(decision.retryAfterSeconds)}.`,
  );
}

/** A short, user-facing wait: seconds below a minute and a half, then whole minutes. */
export function howLong(seconds: number): string {
  if (seconds < 90) {
    return `${seconds} second${seconds === 1 ? '' : 's'}`;
  }
  const minutes = Math.ceil(seconds / 60);

  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/**
 * The client address for per-address limits. On Vercel the platform appends the caller's address to X-Forwarded-For, so the last
 * entry is the one a client cannot forge. (The first entry is whatever the client sent.)
 */
export function clientAddress(headers: Headers): string {
  const hops = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map(h => h.trim())
    .filter(Boolean);

  return (hops.at(-1) ?? headers.get('x-real-ip') ?? 'unknown').slice(0, 64);
}
