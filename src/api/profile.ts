import { supabase } from '../lib/supabase';
import { CLUBS, type Club, type RoundVisibility, type UserClub, type UserProfile } from '../types/domain';

function assertClub(value: string): Club {
  const match = (CLUBS as readonly string[]).includes(value);
  if (!match) throw new Error(`Unknown club from server: ${value}`);
  return value as Club;
}

export async function fetchProfile(userId: string): Promise<UserProfile | null> {
  const { data, error } = await supabase
    .from('users')
    .select('id, email, name, username, default_round_visibility')
    .eq('id', userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return {
    id: data.id,
    email: data.email,
    name: data.name,
    username: data.username,
    defaultRoundVisibility: data.default_round_visibility,
  };
}

/**
 * Claims a username. The server is the only judge — format, the profanity filter
 * and uniqueness all live in `set_username()` — and it answers with a sentence that
 * can be shown as-is.
 */
export async function setUsername(username: string): Promise<string> {
  const { data, error } = await supabase.rpc('set_username', { p_username: username });
  if (error) throw error;
  return data;
}

/**
 * Changes the golfer's default for new rounds. `applyToPast` also re-labels every
 * round they already have — the golfer who goes private usually means "all of it".
 */
export async function setDefaultRoundVisibility(
  userId: string,
  visibility: RoundVisibility,
  applyToPast: boolean,
): Promise<void> {
  const { error } = await supabase
    .from('users')
    .update({ default_round_visibility: visibility })
    .eq('id', userId);
  if (error) throw error;

  if (applyToPast) {
    const { error: roundsError } = await supabase
      .from('rounds')
      .update({ visibility })
      .eq('user_id', userId);
    if (roundsError) throw roundsError;
  }
}

export async function updateProfileName(userId: string, name: string): Promise<void> {
  const { error } = await supabase
    .from('users')
    .update({ name: name.trim() === '' ? null : name.trim() })
    .eq('id', userId);
  if (error) throw error;
}

export async function fetchClubBag(userId: string): Promise<UserClub[]> {
  const { data, error } = await supabase
    .from('user_clubs')
    .select('id, club, label, sort_order, carry_yards')
    .eq('user_id', userId)
    .order('sort_order', { ascending: true });

  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    club: assertClub(row.club),
    label: row.label,
    sortOrder: row.sort_order,
    carryYards: row.carry_yards,
  }));
}

export async function addClubToBag(userId: string, club: Club, sortOrder: number): Promise<void> {
  const { error } = await supabase
    .from('user_clubs')
    .upsert({ user_id: userId, club, sort_order: sortOrder }, { onConflict: 'user_id,club' });
  if (error) throw error;
}

export async function removeClubFromBag(clubRowId: string): Promise<void> {
  const { error } = await supabase.from('user_clubs').delete().eq('id', clubRowId);
  if (error) throw error;
}

export async function setClubCarry(clubRowId: string, carryYards: number | null): Promise<void> {
  const { error } = await supabase.from('user_clubs').update({ carry_yards: carryYards }).eq('id', clubRowId);
  if (error) throw error;
}

/** Persists a whole reordered bag in one round trip. Carries aren't sent, so they're kept. */
export async function reorderClubBag(userId: string, ordered: UserClub[]): Promise<void> {
  const rows = ordered.map((c, index) => ({
    id: c.id,
    user_id: userId,
    club: c.club,
    label: c.label,
    sort_order: index * 10,
  }));
  const { error } = await supabase.from('user_clubs').upsert(rows, { onConflict: 'id' });
  if (error) throw error;
}

export async function resetClubBag(): Promise<void> {
  const { error } = await supabase.rpc('reset_club_bag');
  if (error) throw error;
}

/**
 * Deletes the signed-in golfer's account and every row they own (overview §15).
 *
 * One RPC, not an Edge Function: `delete_account()` removes the `auth.users` row and
 * the schema's cascades take everything else with it. The caller still has to sign
 * out locally afterwards, because the session it holds now names a user who no
 * longer exists.
 */
export async function deleteAccount(): Promise<void> {
  const { error } = await supabase.rpc('delete_account');
  if (error) throw error;
}
