import 'server-only';
import { cookies } from 'next/headers';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorName } from '../log';
import { getRuntime } from '../runtime';

/**
 * Signs out and always removes the session cookies. The library keeps the session when the identity provider answers with an
 * error, so the cookies are deleted here whatever the answer; a failed revocation is logged by name only.
 */
export async function endSession(client: SupabaseClient | null): Promise<void> {
  try {
    const result = await client?.auth.signOut();
    if (result?.error) {
      getRuntime().log.warn({ reason: result.error.name }, 'could not revoke the session; cookies cleared anyway');
    }
  } catch (error) {
    getRuntime().log.warn({ reason: errorName(error) }, 'could not revoke the session; cookies cleared anyway');
  }
  const store = await cookies();
  for (const { name } of store.getAll()) {
    if (name.startsWith('sb-')) {
      store.delete(name);
    }
  }
}
