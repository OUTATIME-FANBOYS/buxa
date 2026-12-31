import 'server-only';
import { headers } from 'next/headers';
import { failure, type ActionState } from '@buxa/shared';
import { getRuntime } from '../../shared/runtime';
import { isHttpError } from '../../shared/http/errors';
import { clientAddress, enforceRateLimit, type RateRule } from '../../shared/rateLimit/limiter';

/**
 * Counts one attempt against each rule, in order, before the identity provider is asked anything. Returns the refusal to show, or
 * null to go on. `identity` gets the caller's address. The provider only sees this server's address, so these limits are ours.
 */
export async function throttled(
  rules: readonly (readonly [RateRule, (address: string) => string])[],
): Promise<ActionState | null> {
  const address = clientAddress(await headers());
  try {
    for (const [rule, identity] of rules) {
      await enforceRateLimit(getRuntime().rateLimiter, rule, identity(address));
    }
  } catch (error) {
    if (isHttpError(error) && error.statusCode === 429) {
      return failure(error.message);
    }
    throw error;
  }

  return null;
}
