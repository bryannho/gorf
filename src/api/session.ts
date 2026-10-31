import { supabase } from '../lib/supabase';

/**
 * The signed-in golfer's id, read from the persisted session (no network).
 *
 * For queries that must be pinned to the caller even though RLS would let them see
 * more — a friend's finished rounds are readable, but they are not "my rounds".
 */
export async function requireUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('Sign in again to continue.');
  return id;
}
