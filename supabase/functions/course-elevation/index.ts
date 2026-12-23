// gorf — ground heights for a course (gps-and-social-spec.md A5). Mirrors
// `course-geometry`, and is called after it so there are holes to draw a box around:
//
//   1. serve the stored grid if it reaches every mapped hole
//   2. otherwise ask USGS for the ground under the whole course, in one request
//   3. store it and return it
//
// With `greens: true` it does the same for the fine ground under each green (A6). That is a
// request of its own, because it is a bigger download and "plays like" mustn't wait for it.
//
// A function of its own because it's an extra: USGS being slow or down must never hold up
// the greens. A failure isn't stored; the next round there asks again.

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

import {
  areaFor,
  covers,
  coversGreens,
  cropGreens,
  exportUrl,
  greensArea,
  hasData,
  openGeoTiff,
  parseGeoTiff,
  type GreenFeature,
  type GreenGrid,
  type Grid,
} from './elevation.ts';

const USER_AGENT = 'gorf/1.1 (golf round tracker; course-elevation edge function)';
const USGS_TIMEOUT_MS = 60_000;
/** About 10 MB rather than 200 KB. Took 18 s when measured. */
const USGS_GREENS_TIMEOUT_MS = 110_000;
const RETRY_MS = [2_000, 5_000];
/** A course with greens nobody had surveyed finely is asked about again after this long. */
const RECHECK_GREENS_MS = 180 * 24 * 60 * 60 * 1000;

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

async function fetchTiff(url: string, timeoutMs: number): Promise<ArrayBuffer> {
  const signal = AbortSignal.timeout(timeoutMs); // Over every try, not each.
  const ask = () => fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal });
  let res = await ask();
  // The service's gateway now and then refuses at once and is fine seconds later. The app
  // won't ask again until the next round, so it is worth a second and third try here.
  for (const wait of RETRY_MS) {
    if (res.status < 500) break;
    await res.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, wait));
    res = await ask();
  }
  if (!res.ok) throw new Error(`USGS responded ${res.status}`);
  // An error comes back as 200 with JSON, which the parser refuses.
  return await res.arrayBuffer();
}

/** The fine ground under each green: stored, or asked for and stored. */
async function greensResponse(admin: SupabaseClient, courseId: string): Promise<Response> {
  const [{ data: features, error: featureError }, { data: stored, error: storedError }] = await Promise.all([
    admin.from('course_hole_features').select('hole_number, geometry').eq('course_id', courseId).eq('kind', 'GREEN'),
    admin.from('course_green_elevations').select('greens, fetched_at').eq('course_id', courseId).maybeSingle(),
  ]);
  if (featureError) throw featureError;
  if (storedError) throw storedError;
  const mapped = (features ?? []) as GreenFeature[];
  // Not stored: the course may simply not be mapped yet.
  if (mapped.length === 0) return json({ status: 'NONE', greens: [] });

  const statusOf = (greens: GreenGrid[]) => (greens.some((g) => g.heights.length > 0) ? 'OK' : 'NONE');
  if (stored) {
    const greens = stored.greens as GreenGrid[];
    const complete = greens.every((g) => g.heights.length > 0);
    const recent = Date.now() - Date.parse(stored.fetched_at as string) < RECHECK_GREENS_MS;
    if (coversGreens(greens, mapped) && (complete || recent)) return json({ status: statusOf(greens), greens });
  }

  const area = greensArea(mapped);
  const raster = area ? openGeoTiff(await fetchTiff(exportUrl(area, { fineOnly: true }), USGS_GREENS_TIMEOUT_MS)) : null;
  const greens = cropGreens(raster, mapped);
  const status = statusOf(greens);
  const { error: saveError } = await admin
    .from('course_green_elevations')
    .upsert({ course_id: courseId, status, greens, fetched_at: new Date().toISOString() });
  if (saveError) console.error('green elevation save failed', courseId, saveError);
  return json({ status, greens });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) return json({ error: 'Function is misconfigured.' }, 500);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: userData } = await admin.auth.getUser(token);
  if (!userData?.user) return json({ error: 'Sign in to load course maps.' }, 401);
  const userId = userData.user.id;

  let courseId = '';
  let greens = false;
  try {
    const body = (await req.json()) as { courseId?: unknown; greens?: unknown };
    courseId = typeof body.courseId === 'string' ? body.courseId.trim() : '';
    greens = body.greens === true;
  } catch {
    return json({ error: 'Expected a JSON body.' }, 400);
  }
  if (!courseId) return json({ error: 'courseId is required.' }, 400);

  try {
    // Mirror the read policy: a manual course is visible only to its creator.
    const { data: course, error: courseError } = await admin
      .from('courses')
      .select('id, latitude, longitude, created_by')
      .eq('id', courseId)
      .maybeSingle();
    if (courseError) throw courseError;
    if (!course || (course.created_by !== null && course.created_by !== userId)) {
      return json({ error: 'Unknown course.' }, 404);
    }
    if (greens) return await greensResponse(admin, courseId);
    if (course.latitude === null || course.longitude === null) return json({ status: 'NONE', grid: null });

    const [{ data: features, error: featureError }, { data: stored, error: storedError }] = await Promise.all([
      admin.from('course_hole_features').select('geometry').eq('course_id', courseId),
      admin.from('course_elevations').select('status, grid').eq('course_id', courseId).maybeSingle(),
    ]);
    if (featureError) throw featureError;
    if (storedError) throw storedError;
    const geometries = (features ?? []).map((f: { geometry: unknown }) => f.geometry);

    if (stored?.status === 'NONE') return json({ status: 'NONE', grid: null });
    if (stored && covers(stored.grid as Grid, geometries)) return json({ status: 'OK', grid: stored.grid });

    const url = exportUrl(areaFor(geometries, { lat: course.latitude, lng: course.longitude }));
    const grid = parseGeoTiff(await fetchTiff(url, USGS_TIMEOUT_MS));
    const status = hasData(grid) ? 'OK' : 'NONE';
    const { error: saveError } = await admin.from('course_elevations').upsert({
      course_id: courseId,
      status,
      grid: status === 'OK' ? grid : {},
      fetched_at: new Date().toISOString(),
    });
    if (saveError) console.error('elevation save failed', courseId, saveError);
    return json({ status, grid: status === 'OK' ? grid : null });
  } catch (e) {
    console.error('course-elevation failed', courseId, e);
    return json({ error: e instanceof Error ? e.message : 'Could not load elevations.' }, 502);
  }
});
