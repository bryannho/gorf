import { supabase } from '../lib/supabase';

/**
 * Push tokens (B3.1). A token belongs to one golfer at a time: registering it takes it
 * from whoever signed in on this phone before, so a borrowed phone doesn't keep
 * receiving its owner's invites.
 */
export async function registerPushToken(token: string, platform: 'ios' | 'android'): Promise<void> {
  const { error } = await supabase.rpc('register_push_token', { p_token: token, p_platform: platform });
  if (error) throw error;
}

export async function unregisterPushToken(token: string): Promise<void> {
  const { error } = await supabase.rpc('unregister_push_token', { p_token: token });
  if (error) throw error;
}
