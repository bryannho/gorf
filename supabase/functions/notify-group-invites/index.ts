// gorf — push for group invites (gps-and-social-spec B3.1, implementation_plan Phase 18).
//
// The client calls this with a group id right after `invite_to_group()` returns.
//
//   1. check the caller is signed in (and, inside the claim, in the group)
//   2. claim every pending invite on the group whose `notified_at` is null — the claim
//      marks them notified in the same statement, so a retry or a second caller finds
//      nothing left and never sends twice
//   3. send one message per registered device through the Expo push API, with
//      `gorf://invite/<id>` in the data so a tap opens the Join flow
//
// Push failures are logged and swallowed. The invite bar is the real surface — it
// arrives over Realtime and on every launch — and push is only how it gets noticed with
// the app closed, so a failed send must never turn into an error for the inviter.
//
// Runs with the service role: push tokens are readable by nobody else.

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

import {
  buildMessages,
  chunk,
  deadTokens,
  EXPO_BATCH_SIZE,
  type ClaimedInvite,
  type ExpoMessage,
  type ExpoTicket,
} from './messages.ts';

const DEFAULT_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const PUSH_TIMEOUT_MS = 10_000;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sends one batch. Returns the tickets, or null when the batch as a whole failed. */
async function sendBatch(pushUrl: string, accessToken: string | undefined, batch: ExpoMessage[]) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Encoding': 'gzip, deflate',
    'Content-Type': 'application/json',
  };
  // Only needed if "enhanced push security" is turned on for the Expo project.
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  try {
    const res = await fetch(pushUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(batch),
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error('expo push responded', res.status, await res.text());
      return null;
    }
    const body = (await res.json()) as { data?: ExpoTicket[]; errors?: unknown };
    if (body.errors) console.error('expo push errors', JSON.stringify(body.errors));
    return body.data ?? [];
  } catch (e) {
    console.error('expo push failed', e);
    return null;
  }
}

async function dropDeadTokens(admin: SupabaseClient, tokens: string[]) {
  for (const token of tokens) {
    const { error } = await admin.rpc('drop_push_token', { p_token: token });
    if (error) console.error('could not drop dead token', error);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  // Overridable so a local stack can point at a stub instead of Expo.
  const pushUrl = Deno.env.get('EXPO_PUSH_URL') || DEFAULT_PUSH_URL;
  const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN') || undefined;

  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: 'Function is misconfigured.' }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: userData } = await admin.auth.getUser(jwt);
  if (!userData?.user) return json({ error: 'Sign in to send invites.' }, 401);

  let groupId = '';
  try {
    const body = (await req.json()) as { groupId?: unknown };
    groupId = typeof body.groupId === 'string' ? body.groupId.trim() : '';
  } catch {
    return json({ error: 'Expected a JSON body.' }, 400);
  }
  if (!UUID.test(groupId)) return json({ error: 'Expected a group id.' }, 400);

  const { data, error } = await admin.rpc('claim_invite_notifications', {
    p_group_id: groupId,
    p_caller: userData.user.id,
  });
  if (error) {
    // "Not in this group." is the one expected refusal; anything else is ours.
    const forbidden = error.message.includes('Not in this group');
    if (!forbidden) console.error('claim failed', error);
    return json({ error: forbidden ? 'Not in this group.' : 'Could not send invites.' }, forbidden ? 403 : 500);
  }

  const claimed = (data ?? []) as ClaimedInvite[];
  const messages = buildMessages(claimed);

  let sent = 0;
  let failed = 0;
  const dead: string[] = [];
  for (const batch of chunk(messages, EXPO_BATCH_SIZE)) {
    const tickets = await sendBatch(pushUrl, accessToken, batch);
    if (tickets === null) {
      failed += batch.length;
      continue;
    }
    tickets.forEach((t) => (t.status === 'ok' ? sent++ : failed++));
    for (const [i, t] of tickets.entries()) {
      if (t.status === 'error') console.error('push ticket error', batch[i]?.data.inviteId, t.message, t.details?.error);
    }
    dead.push(...deadTokens(batch, tickets));
  }
  if (dead.length > 0) await dropDeadTokens(admin, dead);

  // Always 200 once the claim succeeded: the invites exist and the bar will show them.
  return json({ invites: claimed.length, sent, failed });
});
