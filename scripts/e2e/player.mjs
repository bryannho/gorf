// Plays the *other* golfer in a simulator e2e test, against a LOCAL stack only.
//
//   SUPABASE_URL=http://127.0.0.1:57321 SUPABASE_ANON_KEY=<local anon> \
//     node scripts/e2e/player.mjs <sam|jo> <rpc|select|insert|invoke> '<json args>'
//
// Signs in as the seeded fixture user (seed-local.mjs) and calls one RPC, or runs a
// named step. Prints the result as JSON.
import { createClient } from '@supabase/supabase-js';
import ws from 'ws';
import { USERS } from './fixtures.mjs';

const url = process.env.SUPABASE_URL ?? '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) throw new Error(`Refusing non-local Supabase: ${url}`);

const [who, op, rawArgs] = process.argv.slice(2);
const user = USERS.find((u) => u.key === who);
if (!user) throw new Error(`unknown player ${who}`);
const client = createClient(url, process.env.SUPABASE_ANON_KEY ?? '', {
  auth: { persistSession: false },
  realtime: { transport: ws },
});
const { error: authError } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
if (authError) throw authError;
const args = rawArgs ? JSON.parse(rawArgs) : {};

let result;
if (op === 'select') {
  // { table, filter?: {col: val} }
  let q = client.from(args.table).select(args.columns ?? '*');
  for (const [k, v] of Object.entries(args.filter ?? {})) q = q.eq(k, v);
  result = await q;
} else if (op === 'invoke') {
  // { name, body } — an Edge Function, called as this golfer
  result = await client.functions.invoke(args.name, { body: args.body });
} else if (op === 'insert') {
  result = await client.from(args.table).insert(args.row).select();
} else {
  result = await client.rpc(op, args);
}
console.log(JSON.stringify({ data: result.data, error: result.error?.message ?? null }, null, 1));
process.exit(0);
