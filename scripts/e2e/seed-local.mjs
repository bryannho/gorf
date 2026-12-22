// Seeds a LOCAL Supabase stack for simulator end-to-end testing. Refuses any URL that
// isn't loopback, so it can never write to the hosted project.
//
//   SUPABASE_URL=http://127.0.0.1:57321 SUPABASE_SERVICE_ROLE_KEY=<local key> node scripts/e2e/seed-local.mjs
//
// Test accounts are local-only fixtures (fixtures.mjs).
import { createClient } from '@supabase/supabase-js';
import ws from 'ws';
import { USERS } from './fixtures.mjs'; // Node 20 has no global WebSocket, and supabase-js builds a realtime client eagerly

const url = process.env.SUPABASE_URL ?? '';
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
  throw new Error(`Refusing to seed a non-local Supabase: ${url}`);
}
const admin = createClient(url, key, { auth: { persistSession: false }, realtime: { transport: ws } });


// Rancho Park, Los Angeles. Pars and handicaps are OSM's `golf=hole` tags (which repeat
// handicaps 3 and 9 — kept as mapped). Lat/lng is the course outline's centre.
const RANCHO = {
  name: 'Rancho Park Golf Course', facility_name: 'Rancho Park', city: 'Los Angeles', state: 'CA',
  country: 'United States', latitude: 34.0441, longitude: -118.4128, source: 'GOLFCOURSEAPI', external_id: 'e2e-rancho-park',
};
const HOLES = [[4,7],[4,1],[3,15],[5,17],[4,5],[4,9],[4,9],[3,11],[4,3],[4,6],[4,4],[3,10],[4,12],[4,8],[4,3],[3,18],[5,16],[5,14]];

async function main() {
  const ids = {};
  for (const u of USERS) {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true });
    let id = data?.user?.id;
    if (error) {
      const { data: list } = await admin.auth.admin.listUsers();
      id = list.users.find((x) => x.email === u.email)?.id;
      if (!id) throw error;
    }
    ids[u.key] = id;
    const patch = { name: u.name };
    if (u.username) patch.username = u.username;
    const { error: e2 } = await admin.from('users').update(patch).eq('id', id);
    if (e2) console.warn('profile', u.key, e2.message);
  }

  let { data: course } = await admin.from('courses').select('id').eq('external_id', RANCHO.external_id).maybeSingle();
  if (!course) {
    ({ data: course } = await admin.from('courses').insert(RANCHO).select('id').single());
    const { data: tee } = await admin.from('tee_sets')
      .insert({ course_id: course.id, name: 'White', color: 'white', par: 71, hole_count: 18, course_rating: 69.8, slope_rating: 120 })
      .select('id').single();
    await admin.from('tee_set_holes').insert(HOLES.map(([par, hcp], i) => ({ tee_set_id: tee.id, hole_number: i + 1, par, handicap: hcp })));
  }
  // Mark the searches as already asked so the Edge Function never spends vendor quota.
  for (const query of ['rancho', 'rancho park', 'rancho park golf course']) {
    await admin.from('course_search_cache').upsert({ query, fetched_at: new Date().toISOString() }, { onConflict: 'query' });
  }

  // Sam and Jo are friends with each other; the tester adds them in the UI.
  const { error: fe } = await admin.from('friendships').upsert({ requester_id: ids.sam, addressee_id: ids.jo, status: 'ACCEPTED' });
  if (fe) console.warn('friendship', fe.message);

  console.log(JSON.stringify({ users: ids, courseId: course.id }));
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
