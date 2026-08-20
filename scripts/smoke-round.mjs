#!/usr/bin/env node
/**
 * End-to-end smoke test of the round lifecycle against a live Supabase project.
 *
 * Exercises the paths a unit test can't: RLS, the per-purpose CHECK constraints,
 * the recalc_round_hole trigger, and sync_round_hole's idempotency. Run it after
 * any migration that touches rounds, holes, or shots.
 *
 *   node scripts/smoke-round.mjs
 *
 * Reads .env for EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY / SUPABASE_SERVICE_ROLE_KEY.
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line.trim() && !line.trim().startsWith('#'))
    .map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
    }),
);

const URL_BASE = env.EXPO_PUBLIC_SUPABASE_URL;
const ANON = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_BASE || !ANON || !SERVICE) {
  console.error('Missing Supabase env vars in .env');
  process.exit(1);
}

let failures = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  }
}

async function api(path, { token, method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${URL_BASE}${path}`, {
    method,
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

async function makeUser(label) {
  const email = `smoke-${label}-${randomUUID().slice(0, 8)}@example.com`;
  const password = 'smokepass12345';

  const created = await fetch(`${URL_BASE}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!created.ok) throw new Error(`could not create ${label}: ${await created.text()}`);

  const tokenRes = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const tokens = await tokenRes.json();
  const id = (await created.json()).id;
  return { email, id, token: tokens.access_token };
}

async function deleteUser(id) {
  await fetch(`${URL_BASE}/auth/v1/admin/users/${id}`, {
    method: 'DELETE',
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` },
  });
}

function shot(overrides) {
  return { id: randomUUID(), penalty_strokes: 0, ...overrides };
}

async function main() {
  console.log('gorf round smoke test\n');
  const alice = await makeUser('alice');
  const bob = await makeUser('bob');

  try {
    // --- default club bag -----------------------------------------------------
    console.log('signup');
    const bag = await api('/rest/v1/user_clubs?select=club', { token: alice.token });
    check('new user gets a seeded club bag', bag.body.length === 13, bag.body.length);

    // --- course + tee set -----------------------------------------------------
    console.log('\ncourse search');
    const search = await api('/functions/v1/course-search', {
      token: alice.token,
      method: 'POST',
      body: { q: 'pebble beach' },
    });
    check('course-search returns a course', search.body?.courses?.length > 0, search.status);
    const courseId = search.body.courses[0].id;

    const tees = await api(
      `/rest/v1/tee_sets?select=id,name,hole_count&course_id=eq.${courseId}&hole_count=eq.18&limit=1`,
      { token: alice.token },
    );
    check('course has an 18-hole tee set', tees.body.length === 1, tees.body);
    const teeSetId = tees.body[0].id;

    // --- start_round ----------------------------------------------------------
    console.log('\nstart_round');
    const started = await api('/rest/v1/rpc/start_round', {
      token: alice.token,
      method: 'POST',
      body: { p_course_id: courseId, p_tee_set_id: teeSetId, p_hole_count: 18 },
    });
    const roundId = started.body;
    check('start_round returns a round id', typeof roundId === 'string', started.body);

    const holes = await api(
      `/rest/v1/round_holes?select=hole_number,par,yardage&round_id=eq.${roundId}&order=hole_number`,
      { token: alice.token },
    );
    check('18 holes snapshotted', holes.body.length === 18, holes.body.length);
    check('snapshot carries par and yardage', holes.body[0].par > 0 && holes.body[0].yardage > 0, holes.body[0]);

    // --- sync_round_hole + score trigger -------------------------------------
    console.log('\nsync_round_hole');
    const holePayload = {
      hole_number: 1,
      tracking_mode: 'FULL',
      shots: [
        shot({ shot_number: 1, purpose: 'TEE', club: 'DRIVER', drive_direction: 'RIGHT',
               drive_quality: 'DISASTER', fairway: false, playable: false,
               gir_opportunity: false, penalty_strokes: 1 }),
        shot({ shot_number: 2, purpose: 'ATTACK_GREEN', club: 'IRON_7', approach_result: 'SHORT_RIGHT',
               gir_opportunity: false, proximity_feet: 42, decision_error: false, execution_error: true }),
        shot({ shot_number: 3, purpose: 'SHORT_GAME', club: 'WEDGE_54', short_game_type: 'CHIP',
               proximity_feet: 8, decision_error: false, execution_error: false }),
        shot({ shot_number: 4, purpose: 'PUTT', club: 'PUTTER', putt_bucket: 'FT_6_10',
               putt_distance_feet: 8, made: true }),
      ],
    };
    const synced = await api('/rest/v1/rpc/sync_round_hole', {
      token: alice.token,
      method: 'POST',
      body: { p_round_id: roundId, p_hole: holePayload },
    });
    check('score = 4 shots + 1 penalty', synced.body?.score === 5, synced.body);
    check('putts counted from the shot list', synced.body?.putts === 1, synced.body);

    const again = await api('/rest/v1/rpc/sync_round_hole', {
      token: alice.token,
      method: 'POST',
      body: { p_round_id: roundId, p_hole: holePayload },
    });
    check('re-syncing the same hole is idempotent', again.body?.score === 5, again.body);

    // --- quick score ----------------------------------------------------------
    const quick = await api('/rest/v1/rpc/sync_round_hole', {
      token: alice.token,
      method: 'POST',
      body: {
        p_round_id: roundId,
        p_hole: { hole_number: 2, tracking_mode: 'QUICK', quick_score: 6, quick_putts: 2, shots: [] },
      },
    });
    check('quick hole keeps the entered score', quick.body?.score === 6, quick.body);

    // --- constraints ----------------------------------------------------------
    console.log('\nconstraints');
    const badPutt = await api('/rest/v1/rpc/sync_round_hole', {
      token: alice.token,
      method: 'POST',
      body: {
        p_round_id: roundId,
        p_hole: { hole_number: 3, tracking_mode: 'FULL', shots: [
          shot({ shot_number: 1, purpose: 'PUTT', club: 'PUTTER', putt_bucket: 'UNDER_3',
                 made: true, drive_quality: 'GOOD' }),
        ] },
      },
    });
    check('a putt carrying drive fields is rejected', badPutt.status >= 400, badPutt.status);

    const badTee = await api('/rest/v1/rpc/sync_round_hole', {
      token: alice.token,
      method: 'POST',
      body: {
        p_round_id: roundId,
        p_hole: { hole_number: 3, tracking_mode: 'FULL', shots: [
          shot({ shot_number: 1, purpose: 'TEE', club: 'DRIVER' }),
        ] },
      },
    });
    check('a tee shot without direction/quality is rejected', badTee.status >= 400, badTee.status);

    // --- RLS ------------------------------------------------------------------
    console.log('\nRLS');
    const bobSees = await api(`/rest/v1/rounds?select=id&id=eq.${roundId}`, { token: bob.token });
    check("another user can't read the round", Array.isArray(bobSees.body) && bobSees.body.length === 0, bobSees.body);

    const bobHoles = await api(`/rest/v1/round_holes?select=id&round_id=eq.${roundId}`, { token: bob.token });
    check("another user can't read its holes", Array.isArray(bobHoles.body) && bobHoles.body.length === 0, bobHoles.body);

    const bobSync = await api('/rest/v1/rpc/sync_round_hole', {
      token: bob.token,
      method: 'POST',
      body: { p_round_id: roundId, p_hole: { hole_number: 1, tracking_mode: 'FULL', shots: [] } },
    });
    check("another user can't sync into the round", bobSync.status >= 400, bobSync.status);

    // --- 9-hole back nine -----------------------------------------------------
    console.log('\n9-hole round');
    const back9 = await api('/rest/v1/rpc/start_round', {
      token: alice.token,
      method: 'POST',
      body: { p_course_id: courseId, p_tee_set_id: teeSetId, p_hole_count: 9, p_starting_nine: 'BACK' },
    });
    const back9Holes = await api(
      `/rest/v1/round_holes?select=hole_number&round_id=eq.${back9.body}&order=hole_number`,
      { token: alice.token },
    );
    check('back nine is numbered 10-18',
      back9Holes.body.map((h) => h.hole_number).join(',') === '10,11,12,13,14,15,16,17,18',
      back9Holes.body);

    // --- complete + cascade ---------------------------------------------------
    console.log('\ncomplete and delete');
    const completed = await api('/rest/v1/rpc/complete_round', {
      token: alice.token, method: 'POST', body: { p_round_id: roundId },
    });
    check('complete_round succeeds', completed.status < 300, completed.status);

    await api(`/rest/v1/rounds?id=eq.${roundId}`, { token: alice.token, method: 'DELETE' });
    const orphans = await api(`/rest/v1/round_holes?select=id&round_id=eq.${roundId}`, { token: alice.token });
    check('deleting a round cascades to its holes', orphans.body.length === 0, orphans.body);
  } finally {
    await deleteUser(alice.id);
    await deleteUser(bob.id);
  }

  console.log(`\n${failures === 0 ? 'PASS' : `FAIL — ${failures} check(s) failed`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
