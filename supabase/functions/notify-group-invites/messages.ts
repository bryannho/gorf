// gorf — what a group-invite push says (gps-and-social-spec B3.1).
//
// Pure functions, no imports and no Deno globals, so the same file runs in the Edge
// Function and under Jest (like course-geometry/matching.ts).

/** One row from `claim_invite_notifications()`. */
export type ClaimedInvite = {
  invite_id: string;
  invitee_id: string;
  inviter_label: string | null;
  course_name: string | null;
  tokens: string[] | null;
};

/** The Expo push API's message shape — only the fields gorf sends. */
export type ExpoMessage = {
  to: string;
  title?: string;
  body: string;
  sound: 'default';
  data: { url: string; inviteId: string };
  /** iOS groups notifications by this; one thread per invite keeps a retry from stacking. */
  threadId?: string;
  priority: 'high';
};

/** Expo accepts at most 100 messages per request. */
export const EXPO_BATCH_SIZE = 100;

/** `gorf://invite/<id>` — opens the invite bar's Join flow. */
export function inviteUrl(inviteId: string): string {
  return `gorf://invite/${inviteId}`;
}

/** "Jo invited you to play Rancho Park". */
export function inviteBody(inviter: string | null, course: string | null): string {
  const who = inviter?.trim() || 'A friend';
  const where = course?.trim();
  return where ? `${who} invited you to play ${where}` : `${who} invited you to play`;
}

/** One message per device. A golfer with no registered device gets none — the bar still shows the invite. */
export function buildMessages(invites: ClaimedInvite[]): ExpoMessage[] {
  const out: ExpoMessage[] = [];
  for (const invite of invites) {
    const body = inviteBody(invite.inviter_label, invite.course_name);
    for (const token of new Set(invite.tokens ?? [])) {
      out.push({
        to: token,
        body,
        sound: 'default',
        priority: 'high',
        threadId: `invite-${invite.invite_id}`,
        data: { url: inviteUrl(invite.invite_id), inviteId: invite.invite_id },
      });
    }
  }
  return out;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** A ticket from the Expo push API, one per message, in order. */
export type ExpoTicket = {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
};

/**
 * Tokens Expo says will never work again. They are dropped, so a phone that deleted the
 * app stops costing a request on every invite.
 */
export function deadTokens(messages: ExpoMessage[], tickets: ExpoTicket[]): string[] {
  const dead: string[] = [];
  tickets.forEach((ticket, i) => {
    const message = messages[i];
    if (message && ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
      dead.push(message.to);
    }
  });
  return dead;
}
