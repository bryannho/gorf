// gorf — ground heights for a course (gps-and-social-spec.md A5). Mirrors
// `course-geometry`, and is called after it so there are holes to draw a box around:
//
//   1. serve the stored grid if it reaches every mapped hole
//   2. otherwise ask USGS for the ground under the whole course, in one request
//   3. store it and return it
//
// A function of its own because it's an extra: USGS being slow or down must never hold up
// the greens. A failure isn't stored; the next round there asks again.

import { createClient } from 'jsr:@supabase/supabase-js@2';

import { areaFor, covers, exportUrl, hasData, parseGeoTiff, type Grid } from './elevation.ts';

const USER_AGENT = 'gorf/1.1 (golf round tracker; course-elevation edge function)';
const USGS_TIMEOUT_MS = 60_000;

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

async function fetchGrid(url: string): Promise<Grid> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(USGS_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`USGS responded ${res.status}`);
  // An error comes back as 200 with JSON, which parseGeoTiff refuses.
  return parseGeoTiff(await res.arrayBuffer());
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
  try {
    const body = (await req.json()) as { courseId?: unknown };
    courseId = typeof body.courseId === 'string' ? body.courseId.trim() : '';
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

    const grid = await fetchGrid(exportUrl(areaFor(geometries, { lat: course.latitude, lng: course.longitude })));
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
