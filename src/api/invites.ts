import type { RealtimeChannel } from '@supabase/supabase-js';

import { supabase } from '../lib/supabase';

/**
 * Group invites (overview §30, gps-and-social-spec B3.1).
 *
 * Every write is an RPC — `group_invites` has no client write policy — so friendship,
 * blocks, capacity and expiry are checked in one place, server-side. An invite is
 * "expired" when its group closes; there is no stored status for it, and
 * `my_invites()` only ever returns live ones.
 */

export type InviteStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED';

/** One invite on the bar. */
export type GroupInvite = {
  id: string;
  groupId: string;
  inviterId: string;
  inviterUsername: string | null;
  inviterName: string | null;
  /** Null when the group is on a manual course only the inviter can see. */
  courseId: string | null;
  courseName: string | null;
  members: number;
  createdAt: string;
  /** When the group's join window closes, and the invite with it. */
  expiresAt: string;
};

/** A friend in the "Who's playing?" list. */
export type InviteCandidate = {
  userId: string;
  username: string | null;
  name: string | null;
  /** The last group you were both on; recent partners sort first. */
  lastPlayedWith: string | null;
  /** Holes finished, when the friend has a round in progress. They can still be invited. */
  thru: number | null;
  /** For a given group: their invite, if one has been sent. */
  inviteStatus: InviteStatus | null;
  /** For a given group: already on the card. */
  inGroup: boolean;
};

function asStatus(value: string | null): InviteStatus | null {
  return value === 'PENDING' || value === 'ACCEPTED' || value === 'DECLINED' ? value : null;
}

/** Newest first — the bar shows that one, with "+N" for the rest. */
export async function fetchMyInvites(): Promise<GroupInvite[]> {
  const { data, error } = await supabase.rpc('my_invites');
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.invite_id,
    groupId: row.group_id,
    inviterId: row.inviter_id,
    inviterUsername: row.inviter_username,
    inviterName: row.inviter_name,
    courseId: row.course_id,
    courseName: row.course_name,
    members: row.members,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  }));
}

/** Friends to pick from. With a group id, each says whether they're on it or invited. */
export async function fetchInviteCandidates(groupId?: string): Promise<InviteCandidate[]> {
  const { data, error } = await supabase.rpc('invite_candidates', groupId ? { p_group_id: groupId } : {});
  if (error) throw error;
  return (data ?? []).map((row) => ({
    userId: row.user_id,
    username: row.username,
    name: row.name,
    lastPlayedWith: row.last_played_with,
    thru: row.thru,
    inviteStatus: asStatus(row.invite_status),
    inGroup: row.in_group,
  }));
}

/** Returns how many invites went out. Friends already on the card or already asked are skipped. */
export async function inviteToGroup(groupId: string, inviteeIds: string[]): Promise<number> {
  const { data, error } = await supabase.rpc('invite_to_group', {
    p_group_id: groupId,
    p_invitee_ids: inviteeIds,
  });
  if (error) throw error;
  return data;
}

/**
 * Asks the `notify-group-invites` function to push the new invitees. Fire and forget:
 * a failed push is not a failed invite — the bar shows it either way — so this never
 * throws.
 */
export async function notifyGroupInvites(groupId: string): Promise<void> {
  try {
    const { error } = await supabase.functions.invoke('notify-group-invites', { body: { groupId } });
    if (error) console.warn('invite push not sent', error);
  } catch (e) {
    console.warn('invite push not sent', e);
  }
}

/** Joins the invite's group with a round in progress. Returns the group id. */
export async function acceptInvite(inviteId: string, roundId: string): Promise<string> {
  const { data, error } = await supabase.rpc('answer_invite', {
    p_invite_id: inviteId,
    p_accept: true,
    p_round_id: roundId,
  });
  if (error) throw error;
  return data;
}

/** "Not now". */
export async function declineInvite(inviteId: string): Promise<void> {
  const { error } = await supabase.rpc('answer_invite', { p_invite_id: inviteId, p_accept: false });
  if (error) throw error;
}

/**
 * Calls `onChange` whenever one of the golfer's own invites is created or changes.
 * As with the group card, the event is only a doorbell — the caller re-reads
 * `my_invites()` — and `onSubscribed` fires on every (re)connection, which is when
 * anything missed while offline is caught up.
 */
let subscriptionCount = 0;

export function subscribeToMyInvites(
  userId: string,
  onChange: () => void,
  onSubscribed: () => void,
): () => void {
  // `removeChannel` finishes asynchronously, so an effect that re-subscribes at once
  // could be handed the old, already-subscribed channel for the same topic — and
  // supabase-js throws when listeners are added to that (see subscribeToGroup).
  subscriptionCount += 1;
  const channel: RealtimeChannel = supabase
    .channel(`invites:${userId}:${subscriptionCount}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'group_invites', filter: `invitee_id=eq.${userId}` }, onChange);

  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') onSubscribed();
  });

  return () => {
    void supabase.removeChannel(channel);
  };
}

/** `gorf://invite/<id>` → the id. The push notification's deep link (B3.1). */
export function inviteIdFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /(?:^|[/:])invite\/([0-9a-f-]{36})(?:[/?#]|$)/i.exec(url);
  return match?.[1] ?? null;
}
