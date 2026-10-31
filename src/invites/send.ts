import { inviteToGroup, notifyGroupInvites } from '../api/invites';
import { ensurePushRegistration } from '../push/notifications';

/**
 * Sends invites, then the push for them, then — this being one of the two moments it is
 * asked (B3.1) — the push permission prompt, so friends can invite this golfer back.
 *
 * Only the invite itself can fail the call. The push and the prompt are best effort:
 * the invitee's bar shows the invite whether or not a notification ever arrives.
 */
export async function sendInvites(groupId: string, inviteeIds: string[]): Promise<number> {
  if (inviteeIds.length === 0) return 0;
  const sent = await inviteToGroup(groupId, inviteeIds);
  if (sent > 0) void notifyGroupInvites(groupId);
  void ensurePushRegistration({ prompt: true });
  return sent;
}
