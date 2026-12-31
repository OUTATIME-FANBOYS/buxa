import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/** True when the person has a second factor set up and this session has not used it yet. */
export async function owesSecondFactor(client: SupabaseClient): Promise<boolean> {
  const { data } = await client.auth.mfa.getAuthenticatorAssuranceLevel();

  return data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
}
