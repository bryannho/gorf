import * as Linking from 'expo-linking';
import type { RealtimeChannel } from '@supabase/supabase-js';

import { supabase } from '../lib/supabase';
import type { RoundStatus } from '../types/domain';

/**
 * Group rounds (overview §30, gps-and-social-spec B3).
 *
 * A group is a thin layer over its members' own rounds. Membership is set only by
 * `create_group()` / `join_group()` — a trigger refuses a direct write to
 * `rounds.group_id` — and the card is read in one call, `group_scorecard()`, so it
 * can never be assembled from reads that disagree mid-update.
 */

export type GroupHole = {
  holeNumber: number;
  par: number;
  score: number | null;
  /**
   * Whether the hole is finished. A hole in play has a score on the server (one tee
   * shot is a 1) but must not be read as one — the server applies the tracker's own
   * rule and says which holes are done.
   */
  complete: boolean;
};

export type GroupMember = {
  userId: string;
  username: string | null;
  name: string | null;
  roundId: string;
  status: RoundStatus;
  courseName: string;
  teeSetName: string;
  holes: GroupHole[];
};

export type GroupCard = {
  id: string;
  joinCode: string;
  createdBy: string | null;
  open: boolean;
  maxMembers: number;
  members: GroupMember[];
};

export type GroupPeek = {
  groupId: string;
  courseId: string | null;
  courseName: string | null;
  members: number;
};

export async function createGroup(roundId: string): Promise<{ groupId: string; joinCode: string }> {
  const { data, error } = await supabase.rpc('create_group', { p_round_id: roundId });
  if (error) throw error;
  const row = data?.[0];
  if (!row) throw new Error('The group could not be started. Try again.');
  return { groupId: row.group_id, joinCode: row.join_code };
}

/** What a code opens, before a round is committed to it. Null when the code isn't open. */
export async function peekGroup(code: string): Promise<GroupPeek | null> {
  const { data, error } = await supabase.rpc('peek_group', { p_code: normalizeJoinCode(code) });
  if (error) throw error;
  const row = data?.[0];
  if (!row) return null;
  return {
    groupId: row.group_id,
    courseId: row.course_id,
    courseName: row.course_name,
    members: row.members,
  };
}

export async function joinGroup(roundId: string, code: string): Promise<string> {
  const { data, error } = await supabase.rpc('join_group', {
    p_round_id: roundId,
    p_code: normalizeJoinCode(code),
  });
  if (error) throw error;
  return data;
}

export async function leaveGroup(roundId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_group', { p_round_id: roundId });
  if (error) throw error;
}

// --- the card ------------------------------------------------------------------

type CardJson = {
  group: {
    id: string;
    join_code: string;
    created_by: string | null;
    open: boolean;
    max_members: number;
  } | null;
  members: {
    user_id: string;
    username: string | null;
    name: string | null;
    round_id: string;
    status: string;
    course_name: string;
    tee_set_name: string;
    holes: { hole_number: number; par: number; score: number | null; complete: boolean }[];
  }[];
};

export async function fetchGroupCard(groupId: string): Promise<GroupCard> {
  const { data, error } = await supabase.rpc('group_scorecard', { p_group_id: groupId });
  if (error) throw error;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('The group card could not be read.');
  }
  // `returns jsonb` flattens to Json; the shape is pinned by social.test.sql.
  const card = data as unknown as CardJson;
  if (!card.group) throw new Error('That group no longer exists.');

  return {
    id: card.group.id,
    joinCode: card.group.join_code,
    createdBy: card.group.created_by,
    open: card.group.open,
    maxMembers: card.group.max_members,
    members: card.members.map((m) => ({
      userId: m.user_id,
      username: m.username,
      name: m.name,
      roundId: m.round_id,
      status: m.status === 'COMPLETED' ? 'COMPLETED' : 'IN_PROGRESS',
      courseName: m.course_name,
      teeSetName: m.tee_set_name,
      holes: m.holes.map((h) => ({
        holeNumber: h.hole_number,
        par: h.par,
        score: h.score,
        complete: h.complete,
      })),
    })),
  };
}

/**
 * Listens for anything that changes the card and calls `onChange`. Realtime is only
 * the doorbell: the caller re-reads `group_scorecard()` rather than patching rows in,
 * so a missed or out-of-order event can't leave the card wrong — the next read fixes
 * it. `onSubscribed` fires on every (re)connection, which is when anything missed
 * while a phone was out of signal gets caught up.
 *
 * Realtime applies RLS per subscriber, so this hears about exactly the rows
 * `can_view_round()` already lets the member read.
 */
export function subscribeToGroup(
  groupId: string,
  roundIds: string[],
  onChange: () => void,
  onSubscribed: () => void,
): () => void {
  let channel: RealtimeChannel = supabase
    .channel(`group:${groupId}:${roundIds.join(',')}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rounds', filter: `group_id=eq.${groupId}` }, onChange);

  if (roundIds.length > 0) {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'round_holes', filter: `round_id=in.(${roundIds.join(',')})` },
      onChange,
    );
  }
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') onSubscribed();
  });

  return () => {
    void supabase.removeChannel(channel);
  };
}

// --- codes and links ---------------------------------------------------------------

/** Upper-cased, spaces and dashes dropped — "abc 123" and "ABC-123" are the same code. */
export function normalizeJoinCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * `gorf://group/<CODE>`. Fixed to the app's scheme rather than `Linking.createURL`,
 * because the same string feeds the QR code, which has to be short enough to fit
 * (src/group/qr.ts) and identical on every build.
 */
export function groupLink(code: string): string {
  return `gorf://group/${normalizeJoinCode(code)}`;
}

/** The same link as an Expo URL, for the share sheet on a development build. */
export function groupShareLink(code: string): string {
  return Linking.createURL(`group/${normalizeJoinCode(code)}`);
}
