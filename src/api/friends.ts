import * as Linking from 'expo-linking';

import { supabase } from '../lib/supabase';
import type { RoundVisibility } from '../types/domain';
import type { Metric } from '../types/stats';
import { toMetric, type MetricRow } from './stats';

/**
 * Friends (overview §30, gps-and-social-spec B1–B2).
 *
 * Every write here is an RPC: the friendship, block and report tables carry no
 * client write policies, so the rules (requests must be accepted, a block ends the
 * friendship, a block reads as "not found") live in one place, server-side.
 *
 * A friend's profile is never read from `users` — that row holds an email address.
 * The RPCs return a username and a name and nothing else.
 */

export type FriendState = 'FRIEND' | 'INCOMING' | 'OUTGOING';

export type FriendRow = {
  userId: string;
  username: string | null;
  name: string | null;
  state: FriendState;
  since: string;
};

export type BlockedRow = {
  userId: string;
  username: string | null;
  name: string | null;
  blockedAt: string;
};

export type ReportReason = 'OFFENSIVE_USERNAME' | 'HARASSMENT' | 'SPAM' | 'OTHER';

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  OFFENSIVE_USERNAME: 'Offensive username',
  HARASSMENT: 'Harassment',
  SPAM: 'Spam',
  OTHER: 'Something else',
};

/** The headline line on a friend's profile (B2): four figures, nothing else. */
export type FriendSummary = {
  userId: string;
  username: string | null;
  name: string | null;
  rounds: number;
  avgScorePer18: Metric;
  fairwayPct: Metric;
  girPct: Metric;
};

function asState(value: string): FriendState {
  if (value === 'FRIEND' || value === 'INCOMING' || value === 'OUTGOING') return value;
  throw new Error(`Unknown friendship state from server: ${value}`);
}

export async function listFriends(): Promise<FriendRow[]> {
  const { data, error } = await supabase.rpc('list_friends');
  if (error) throw error;
  return (data ?? []).map((row) => ({
    userId: row.user_id,
    username: row.username,
    name: row.name,
    state: asState(row.state),
    since: row.since,
  }));
}

export type GolferMatch = {
  userId: string;
  username: string;
  name: string | null;
  /** Where the two of you already stand, or null if nobody has asked. */
  state: FriendState | null;
};

/** The server answers nothing below this, so there is no point asking. */
export const MIN_GOLFER_QUERY = 2;

/** Golfers whose username contains `query` or whose name has a word starting with it, best match first. */
export async function searchGolfers(query: string): Promise<GolferMatch[]> {
  const { data, error } = await supabase.rpc('search_golfers', { p_query: query });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    userId: row.user_id,
    username: row.username,
    name: row.name ?? null,
    state: row.state === null ? null : asState(row.state),
  }));
}

/**
 * Asks by exact username. Resolves to `ACCEPTED` when the other golfer had already
 * asked — asking back is how you say yes — and `PENDING` otherwise.
 */
export async function sendFriendRequest(username: string): Promise<'PENDING' | 'ACCEPTED'> {
  const { data, error } = await supabase.rpc('send_friend_request', { p_username: username.trim() });
  if (error) throw error;
  return data;
}

export async function respondToFriendRequest(requesterId: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('respond_friend_request', {
    p_requester_id: requesterId,
    p_accept: accept,
  });
  if (error) throw error;
}

/** Unfriend, cancel an outgoing request, or decline an incoming one. */
export async function removeFriend(userId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_friend', { p_user_id: userId });
  if (error) throw error;
}

export async function blockUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc('block_user', { p_user_id: userId });
  if (error) throw error;
}

export async function unblockUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc('unblock_user', { p_user_id: userId });
  if (error) throw error;
}

export async function listBlocked(): Promise<BlockedRow[]> {
  const { data, error } = await supabase.rpc('list_blocked');
  if (error) throw error;
  return (data ?? []).map((row) => ({
    userId: row.user_id,
    username: row.username,
    name: row.name,
    blockedAt: row.blocked_at,
  }));
}

export async function reportUser(userId: string, reason: ReportReason, details?: string): Promise<void> {
  const { error } = await supabase.rpc('report_user', {
    p_user_id: userId,
    p_reason: reason,
    p_details: details ?? undefined,
  });
  if (error) throw error;
}

type FriendSummaryRow = {
  user_id: string;
  username: string | null;
  name: string | null;
  rounds: number | string;
  avg_score_per_18: MetricRow | null;
  fairway_pct: MetricRow | null;
  gir_pct: MetricRow | null;
};

export async function fetchFriendSummary(userId: string): Promise<FriendSummary> {
  const { data, error } = await supabase.rpc('friend_summary', { p_user_id: userId });
  if (error) throw error;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('That golfer is no longer on your friends list.');
  }
  // `returns jsonb` flattens to Json; the shape is pinned by social.test.sql.
  const row = data as unknown as FriendSummaryRow;
  return {
    userId: row.user_id,
    username: row.username,
    name: row.name,
    rounds: Number(row.rounds),
    avgScorePer18: toMetric(row.avg_score_per_18),
    fairwayPct: toMetric(row.fairway_pct),
    girPct: toMetric(row.gir_pct),
  };
}

// --- a friend's rounds --------------------------------------------------------

export type FriendRound = {
  id: string;
  playedAt: string;
  courseName: string;
  teeSetName: string;
  holeCount: number;
  score: number | null;
  toPar: number | null;
  holes: { holeNumber: number; par: number; score: number | null }[];
};

type FriendRoundRow = {
  id: string;
  played_at: string;
  course_name: string;
  tee_set_name: string;
  hole_count: number;
  round_holes: { hole_number: number; par: number; score: number | null }[];
};

function toFriendRound(row: FriendRoundRow): FriendRound {
  const holes = [...row.round_holes]
    .sort((a, b) => a.hole_number - b.hole_number)
    .map((h) => ({ holeNumber: h.hole_number, par: h.par, score: h.score }));
  const scored = holes.filter((h) => h.score !== null);
  const score = scored.reduce((sum, h) => sum + (h.score ?? 0), 0);
  const par = scored.reduce((sum, h) => sum + h.par, 0);
  return {
    id: row.id,
    playedAt: row.played_at,
    courseName: row.course_name,
    teeSetName: row.tee_set_name,
    holeCount: row.hole_count,
    score: scored.length > 0 ? score : null,
    toPar: scored.length > 0 ? score - par : null,
    holes,
  };
}

/**
 * The scorecard columns only. Shots are not asked for — and would not come back if
 * they were: `shots` has no policy for anyone but the owner.
 */
const FRIEND_ROUND_SELECT =
  'id, played_at, course_name, tee_set_name, hole_count, round_holes (hole_number, par, score)';

/** A friend's finished, shared rounds. RLS (`can_view_round`) decides which. */
export async function fetchFriendRounds(userId: string, limit = 30): Promise<FriendRound[]> {
  const { data, error } = await supabase
    .from('rounds')
    .select(FRIEND_ROUND_SELECT)
    .eq('user_id', userId)
    .eq('status', 'COMPLETED')
    .order('played_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map((row) => toFriendRound(row as FriendRoundRow));
}

export async function fetchFriendRound(roundId: string): Promise<FriendRound | null> {
  const { data, error } = await supabase
    .from('rounds')
    .select(FRIEND_ROUND_SELECT)
    .eq('id', roundId)
    .maybeSingle();
  if (error) throw error;
  return data ? toFriendRound(data as FriendRoundRow) : null;
}

// --- share links --------------------------------------------------------------

/**
 * `gorf://friend/<username>` — the share-link half of "username search or share
 * link" (B1). Opening it lands on Friends with the name searched for; nothing is sent
 * until the golfer taps.
 */
export function friendLink(username: string): string {
  return Linking.createURL(`friend/${encodeURIComponent(username)}`);
}

export const VISIBILITY_LABELS: Record<RoundVisibility, string> = {
  FRIENDS: 'Friends',
  PRIVATE: 'Only me',
};
