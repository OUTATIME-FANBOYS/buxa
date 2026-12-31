import { z } from 'zod';

/**
 * Whether Supabase makes people confirm their email before they get a session.
 *
 * We deliberately do NOT trust an `email_verified` flag inside the token: it lives in `user_metadata`, which the user can edit.
 * The reliable control is the project's "Confirm email" setting: when it is on, an unconfirmed account never receives a token.
 * This reads that setting from Supabase's public auth settings, so the API can refuse to run in production without it.
 */
type EmailConfirmation = 'required' | 'not-required' | 'unknown';

/** The part of Supabase's public auth settings this check reads. Anything else in the reply is ignored. */
const SupabaseAuthSettings = z.object({
  mailer_autoconfirm: z.boolean(),
  external: z.object({ anonymous_users: z.boolean().optional() }).optional(),
});
export type StartupDecision = 'ok' | 'warn' | 'refuse';

export async function readEmailConfirmation(opts: {
  supabaseUrl: string;
  publishableKey: string;
  fetch?: typeof fetch;
}): Promise<EmailConfirmation> {
  const doFetch = opts.fetch ?? fetch;
  try {
    const response = await doFetch(`${opts.supabaseUrl.replace(/\/+$/, '')}/auth/v1/settings`, {
      headers: { apikey: opts.publishableKey },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return 'unknown';
    }
    const settings = SupabaseAuthSettings.safeParse(await response.json());
    if (!settings.success) {
      return 'unknown';
    }

    // Anonymous sign-in gives out sessions with no confirmed address, the same as auto-confirm.
    const open = settings.data.mailer_autoconfirm || settings.data.external?.anonymous_users === true;

    return open ? 'not-required' : 'required';
  } catch {
    return 'unknown';
  }
}

/**
 * Fail closed where it matters: production serves only once the settings are read and require confirmation. The caller does not
 * remember an `unknown` result, so service resumes as soon as a later check succeeds.
 */
export function decideStartup(result: EmailConfirmation, nodeEnv: string): StartupDecision {
  if (result === 'required') {
    return 'ok';
  }

  return nodeEnv === 'production' ? 'refuse' : 'warn';
}
