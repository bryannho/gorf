// gorf — OpenStreetMap course geometry (gps-and-social-spec.md A1, implementation_plan
// §9 Phase 12). Mirrors `course-search`:
//
//   1. serve the cached geometry if this course was fetched recently
//   2. otherwise read every golf feature within ~2 km of the course from our own copy of
//      OpenStreetMap (tiles.ts), which scripts/import-osm-golf.mjs loads
//   3. match features to hole numbers (matching.ts), cross-checking par against
//      the scorecard
//   4. replace the course's cached rows, remember the fetch, return the geometry
//
// It used to ask the public Overpass servers. They aren't meant as an app's backend, and
// when they refused, a course nobody had played yet opened with no map. A failed read is
// remembered for a minute, so taps on the app's retry don't pile up.

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

import { matchCourse, type CourseContext, type HoleCoverage, type OsmElement } from './matching.ts';
import {
  decodeTile,
  elementsNear,
  MANIFEST_PATH,
  TILE_BUCKET,
  tileKeysAround,
  tilePath,
  type Manifest,
} from './tiles.ts';

const SEARCH_RADIUS_M = 2000;

/** How long each outcome counts as current. Errors are retried far sooner. */
const TTL_MS: Record<string, number> = {
  OK: 30 * 24 * 60 * 60 * 1000,
  EMPTY: 14 * 24 * 60 * 60 * 1000,
  MISMATCH: 14 * 24 * 60 * 60 * 1000,
  ERROR: 60 * 1000,
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type FeatureRow = {
  hole_number: number;
  kind: string;
  geometry: unknown;
  properties: Record<string, unknown>;
};

type GeometryResponse = {
  status: 'OK' | 'EMPTY' | 'MISMATCH' | 'ERROR' | 'NO_LOCATION';
  fetched_at: string | null;
  osm_course: string | null;
  coverage: HoleCoverage[];
  features: FeatureRow[];
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function readCached(admin: SupabaseClient, courseId: string): Promise<FeatureRow[]> {
  const { data, error } = await admin
    .from('course_hole_features')
    .select('hole_number, kind, geometry, properties')
    .eq('course_id', courseId)
    .order('hole_number', { ascending: true });
  if (error) throw error;
  return (data ?? []) as FeatureRow[];
}

async function loadCourseContext(
  admin: SupabaseClient,
  courseId: string,
): Promise<(CourseContext & { id: string }) | null | 'NO_LOCATION'> {
  const { data: course, error } = await admin
    .from('courses')
    .select('id, name, facility_name, latitude, longitude, created_by')
    .eq('id', courseId)
    .maybeSingle();
  if (error) throw error;
  if (!course) return null;
  if (course.latitude === null || course.longitude === null) return 'NO_LOCATION';

  const { data: holes, error: holeError } = await admin
    .from('tee_set_holes')
    .select('hole_number, par, yardage, tee_sets!inner(course_id, hole_count)')
    .eq('tee_sets.course_id', courseId);
  if (holeError) throw holeError;

  const pars = new Map<number, Set<number>>();
  const longestYards = new Map<number, number>();
  let holeCount = 9;
  for (const row of (holes ?? []) as { hole_number: number; par: number; yardage: number | null }[]) {
    const set = pars.get(row.hole_number) ?? new Set<number>();
    set.add(row.par);
    pars.set(row.hole_number, set);
    if (row.yardage !== null) {
      longestYards.set(row.hole_number, Math.max(row.yardage, longestYards.get(row.hole_number) ?? 0));
    }
    if (row.hole_number > 9) holeCount = 18;
  }

  return {
    id: course.id,
    name: course.name,
    facilityName: course.facility_name,
    lat: course.latitude,
    lng: course.longitude,
    pars,
    longestYards,
    holeCount,
  };
}

/**
 * Every golf feature near a course. A square the manifest doesn't name has no golf mapped
 * in it, or is outside the countries we've loaded. One it names that can't be read is an
 * error, so it is never cached as "not mapped".
 */
async function readElements(admin: SupabaseClient, lat: number, lng: number): Promise<OsmElement[]> {
  const bucket = admin.storage.from(TILE_BUCKET);
  const read = async (path: string): Promise<Blob> => {
    const { data, error } = await bucket.download(path);
    if (error) throw new Error(`Could not read ${path}: ${error.message}`);
    return data;
  };

  const manifest = JSON.parse(await (await read(MANIFEST_PATH)).text()) as Manifest;
  const keys = tileKeysAround({ lat, lng }, SEARCH_RADIUS_M).filter((key) => key in manifest.tiles);
  const tiles = await Promise.all(
    keys.map(async (key) => {
      const unzipped = (await read(tilePath(key))).stream().pipeThrough(new DecompressionStream('gzip'));
      return decodeTile(await new Response(unzipped).text());
    }),
  );
  return elementsNear(tiles.flat(), { lat, lng }, SEARCH_RADIUS_M);
}

async function recordFetch(
  admin: SupabaseClient,
  courseId: string,
  row: { status: string; osm_course: string | null; coverage: unknown; warnings: unknown },
): Promise<string> {
  const fetchedAt = new Date().toISOString();
  const { error } = await admin
    .from('course_geometry_fetches')
    .upsert({ course_id: courseId, fetched_at: fetchedAt, ...row }, { onConflict: 'course_id' });
  if (error) console.error('fetch bookkeeping failed', courseId, error);
  return fetchedAt;
}

async function refresh(
  admin: SupabaseClient,
  course: CourseContext & { id: string },
  hasMap: boolean,
): Promise<GeometryResponse> {
  const elements = await readElements(admin, course.lat, course.lng);
  // A course abroad may still have the map Overpass once gave it. Finding nothing at all
  // there means we haven't loaded that country, not that the course is gone.
  if (elements.length === 0 && hasMap) throw new Error('No golf features here; keeping the stored map');
  const result = matchCourse(elements, course);

  // Replace, never merge: a hole re-mapped in OSM must not keep its old green. Old
  // rounds are unaffected — their green centre is snapshotted on the round (§4).
  const { error: deleteError } = await admin.from('course_hole_features').delete().eq('course_id', course.id);
  if (deleteError) throw deleteError;

  if (result.features.length > 0) {
    const fetchedAt = new Date().toISOString();
    const { error: insertError } = await admin.from('course_hole_features').insert(
      result.features.map((f) => ({
        course_id: course.id,
        hole_number: f.holeNumber,
        kind: f.kind,
        geometry: f.geometry,
        source: 'OSM',
        external_id: f.externalId,
        properties: f.properties,
        fetched_at: fetchedAt,
      })),
    );
    if (insertError) throw insertError;
  }

  for (const warning of result.warnings) console.warn('course-geometry', course.id, warning);

  const fetchedAt = await recordFetch(admin, course.id, {
    status: result.status,
    osm_course: result.osmCourse,
    coverage: result.coverage,
    warnings: result.warnings,
  });

  return {
    status: result.status,
    fetched_at: fetchedAt,
    osm_course: result.osmCourse,
    coverage: result.coverage,
    features: result.features.map((f) => ({
      hole_number: f.holeNumber,
      kind: f.kind,
      geometry: f.geometry,
      properties: f.properties,
    })),
  };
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

  // Signed-in callers only: a refresh is real work, and only golfers need one.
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
    const { data: visible } = await admin
      .from('courses')
      .select('id, created_by')
      .eq('id', courseId)
      .maybeSingle();
    if (!visible || (visible.created_by !== null && visible.created_by !== userId)) {
      return json({ error: 'Unknown course.' }, 404);
    }

    const course = await loadCourseContext(admin, courseId);
    if (course === null) return json({ error: 'Unknown course.' }, 404);
    if (course === 'NO_LOCATION') {
      // Manual courses have no lat/long, so there is nowhere to look. Crowd marks
      // still work for them.
      const none: GeometryResponse = {
        status: 'NO_LOCATION',
        fetched_at: null,
        osm_course: null,
        coverage: [],
        features: [],
      };
      return json(none);
    }

    const { data: previous } = await admin
      .from('course_geometry_fetches')
      .select('fetched_at, status, osm_course, coverage')
      .eq('course_id', courseId)
      .maybeSingle();

    const fresh =
      previous &&
      Date.now() - new Date(previous.fetched_at).getTime() < (TTL_MS[previous.status] ?? 0);

    if (fresh && previous) {
      const cached: GeometryResponse = {
        status: previous.status,
        fetched_at: previous.fetched_at,
        osm_course: previous.osm_course,
        coverage: previous.coverage as HoleCoverage[],
        features: await readCached(admin, courseId),
      };
      return json(cached);
    }

    try {
      return json(await refresh(admin, course, previous?.status === 'OK'));
    } catch (e) {
      console.error('course-geometry refresh failed', courseId, e);
      // Remember the failure for a minute, and keep serving whatever was cached —
      // an outage should not take a course's greens away.
      if (!previous || previous.status === 'ERROR') {
        await recordFetch(admin, courseId, {
          status: 'ERROR',
          osm_course: null,
          coverage: [],
          warnings: [e instanceof Error ? e.message : 'refresh failed'],
        });
      }
      const fallback: GeometryResponse = {
        status: previous && previous.status !== 'ERROR' ? previous.status : 'ERROR',
        fetched_at: previous?.fetched_at ?? null,
        osm_course: previous?.osm_course ?? null,
        coverage: (previous?.coverage as HoleCoverage[] | undefined) ?? [],
        features: await readCached(admin, courseId),
      };
      return json(fallback);
    }
  } catch (e) {
    console.error('course-geometry failed', courseId, e);
    return json({ error: e instanceof Error ? e.message : 'Could not load the course map.' }, 502);
  }
});
