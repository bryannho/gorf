// gorf — GolfCourseAPI proxy (implementation_plan §4).
//
//   1. search the local `courses` cache first
//   2. on a thin result, query GolfCourseAPI
//   3. upsert course + tee_sets + tee_set_holes by (source, external_id)
//   4. return local rows
//
// The vendor key lives in the GOLF_COURSE_API_KEY secret and never reaches the app.

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

const VENDOR_BASE = 'https://api.golfcourseapi.com/v1';
const SOURCE = 'GOLFCOURSEAPI';
/** How long a query counts as already-asked before we spend vendor quota again. */
const QUERY_CACHE_DAYS = 30;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type VendorHole = { par?: number; yardage?: number; handicap?: number };
type VendorTee = {
  tee_name?: string;
  course_rating?: number;
  slope_rating?: number;
  total_yards?: number;
  number_of_holes?: number;
  par_total?: number;
  holes?: VendorHole[];
};
type VendorCourse = {
  id?: number | string;
  club_name?: string;
  course_name?: string;
  location?: {
    address?: string;
    city?: string;
    state?: string;
    country?: string;
    latitude?: number;
    longitude?: number;
  };
  /** /search sends a count per gender; /courses/{id} sends the tee list. */
  tees?: Record<string, VendorTee[] | number>;
};

type CourseResult = {
  id: string;
  name: string;
  facility_name: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  source: string;
  external_id: string | null;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Postgres `ilike` wildcards, with the user's own %/_ neutralized. */
function likePattern(q: string): string {
  return `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
}

async function searchLocal(admin: SupabaseClient, q: string, userId: string | null) {
  const pattern = likePattern(q);
  const { data, error } = await admin
    .from('courses')
    .select('id, name, facility_name, city, state, country, source, external_id, created_by')
    .or(`name.ilike.${pattern},facility_name.ilike.${pattern},city.ilike.${pattern}`)
    .limit(25);

  if (error) throw error;

  // Mirror the read policy: manual courses are visible only to their creator.
  return (data ?? [])
    .filter((row) => row.created_by === null || row.created_by === userId)
    .map(({ created_by: _createdBy, ...rest }) => rest as CourseResult);
}

/** Normalized so "Pebble Beach" and " pebble  beach " are the same cache key. */
function normalizeQuery(q: string): string {
  return q.toLowerCase().replace(/\s+/g, ' ').trim();
}

async function wasRecentlyFetched(admin: SupabaseClient, query: string): Promise<boolean> {
  const { data, error } = await admin
    .from('course_search_cache')
    .select('fetched_at')
    .eq('query', query)
    .maybeSingle();

  if (error || !data) return false;

  const ageMs = Date.now() - new Date(data.fetched_at).getTime();
  return ageMs < QUERY_CACHE_DAYS * 24 * 60 * 60 * 1000;
}

async function markFetched(admin: SupabaseClient, query: string): Promise<void> {
  const { error } = await admin
    .from('course_search_cache')
    .upsert({ query, fetched_at: new Date().toISOString() }, { onConflict: 'query' });
  if (error) console.error('cache bookkeeping failed', error);
}

async function fetchVendor(apiKey: string, q: string): Promise<VendorCourse[]> {
  const url = `${VENDOR_BASE}/search?search_query=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { Authorization: `Key ${apiKey}` } });

  if (!res.ok) {
    throw new Error(`GolfCourseAPI responded ${res.status}`);
  }
  const body = (await res.json()) as { courses?: VendorCourse[] };
  return body.courses ?? [];
}

/**
 * The vendor's /search payload summarizes tees as counts (`{"male": 4}`) for most
 * courses — only the full course record carries per-hole pars. Without this call a
 * cached course lands with zero tee sets and dead-ends at "No tee sets on file".
 */
async function fetchVendorCourse(apiKey: string, externalId: string): Promise<VendorCourse | null> {
  const res = await fetch(`${VENDOR_BASE}/courses/${encodeURIComponent(externalId)}`, {
    headers: { Authorization: `Key ${apiKey}` },
  });

  if (!res.ok) {
    throw new Error(`GolfCourseAPI responded ${res.status}`);
  }
  const body = (await res.json()) as { course?: VendorCourse } & VendorCourse;
  return body.course ?? body ?? null;
}

/** True when the payload carries at least one tee set with usable per-hole pars. */
function hasHoleData(vendor: VendorCourse): boolean {
  return Object.values(vendor.tees ?? {}).some(
    (tees) => Array.isArray(tees) && tees.some((t) => (t?.holes ?? []).length > 0),
  );
}

/** Upserts one vendor course and its tee sets; returns the local course row. */
async function upsertCourse(admin: SupabaseClient, vendor: VendorCourse): Promise<CourseResult | null> {
  const externalId = vendor.id === undefined || vendor.id === null ? null : String(vendor.id);
  if (!externalId) return null;

  const name = vendor.course_name ?? vendor.club_name;
  if (!name) return null;

  const { data: course, error: courseError } = await admin
    .from('courses')
    .upsert(
      {
        name,
        facility_name: vendor.club_name ?? null,
        city: vendor.location?.city ?? null,
        state: vendor.location?.state ?? null,
        country: vendor.location?.country ?? null,
        latitude: vendor.location?.latitude ?? null,
        longitude: vendor.location?.longitude ?? null,
        source: SOURCE,
        external_id: externalId,
      },
      { onConflict: 'source,external_id' },
    )
    .select('id, name, facility_name, city, state, country, source, external_id')
    .single();

  if (courseError) throw courseError;

  await upsertTeeSets(admin, course.id, vendor);
  return course as CourseResult;
}

async function upsertTeeSets(admin: SupabaseClient, courseId: string, vendor: VendorCourse) {
  const genders = vendor.tees ?? {};

  for (const [rawGender, tees] of Object.entries(genders)) {
    // /search summarizes this as a count; only the full course record is a list.
    if (!Array.isArray(tees)) continue;

    const gender = rawGender.toUpperCase() === 'FEMALE' ? 'FEMALE'
      : rawGender.toUpperCase() === 'MALE' ? 'MALE'
      : 'UNSPECIFIED';

    for (const tee of tees ?? []) {
      const teeName = tee.tee_name?.trim();
      if (!teeName) continue;

      const holes = (tee.holes ?? []).filter((h) => typeof h.par === 'number');
      // A tee set with no per-hole pars can't be snapshotted into a round, so skip it.
      if (holes.length !== 9 && holes.length !== 18) continue;

      const { data: teeSet, error: teeError } = await admin
        .from('tee_sets')
        .upsert(
          {
            course_id: courseId,
            name: teeName,
            color: teeName,
            gender,
            yardage: tee.total_yards ?? null,
            course_rating: tee.course_rating ?? null,
            slope_rating: tee.slope_rating ?? null,
            par: tee.par_total ?? holes.reduce((sum, h) => sum + (h.par ?? 0), 0),
            hole_count: holes.length,
            external_id: `${vendor.id ?? ''}:${gender}:${teeName}`,
          },
          { onConflict: 'course_id,name,gender' },
        )
        .select('id')
        .single();

      if (teeError) throw teeError;

      const holeRows = holes.map((hole, index) => ({
        tee_set_id: teeSet.id,
        hole_number: index + 1,
        par: hole.par as number,
        yardage: hole.yardage ?? null,
        // The vendor sometimes sends 0 for "unknown"; the column requires 1–18.
        handicap: hole.handicap && hole.handicap >= 1 && hole.handicap <= 18 ? hole.handicap : null,
      }));

      const { error: holeError } = await admin
        .from('tee_set_holes')
        .upsert(holeRows, { onConflict: 'tee_set_id,hole_number' });

      if (holeError) throw holeError;
    }
  }
}

/**
 * Fills in tee sets for an already-cached course. Returns the resulting count so
 * the caller can tell "vendor has no hole data" from "we just fetched it".
 */
async function hydrateCourse(admin: SupabaseClient, apiKey: string, courseId: string): Promise<number> {
  const { data: course, error } = await admin
    .from('courses')
    .select('id, source, external_id')
    .eq('id', courseId)
    .maybeSingle();

  if (error) throw error;
  if (!course) throw new Error('Unknown course.');

  const { count: existing } = await admin
    .from('tee_sets')
    .select('id', { count: 'exact', head: true })
    .eq('course_id', course.id);

  if (existing && existing > 0) return existing;
  if (course.source !== SOURCE || !course.external_id) return 0;

  const vendor = await fetchVendorCourse(apiKey, course.external_id);
  if (!vendor || !hasHoleData(vendor)) return 0;

  await upsertTeeSets(admin, course.id, vendor);

  const { count } = await admin
    .from('tee_sets')
    .select('id', { count: 'exact', head: true })
    .eq('course_id', course.id);

  return count ?? 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const apiKey = Deno.env.get('GOLF_COURSE_API_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: 'Function is misconfigured.' }, 500);
  }

  // Require a signed-in caller: this function spends vendor quota.
  const authHeader = req.headers.get('Authorization') ?? '';
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const token = authHeader.replace(/^Bearer\s+/i, '');
  const { data: userData } = await admin.auth.getUser(token);
  if (!userData?.user) return json({ error: 'Sign in to search courses.' }, 401);
  const userId = userData.user.id;

  let query = '';
  let hydrateCourseId = '';
  try {
    const body = (await req.json()) as { q?: unknown; courseId?: unknown };
    query = typeof body.q === 'string' ? body.q.trim() : '';
    hydrateCourseId = typeof body.courseId === 'string' ? body.courseId.trim() : '';
  } catch {
    return json({ error: 'Expected a JSON body.' }, 400);
  }

  // Hydrate mode: fill in one course's tee sets on demand (one vendor call per
  // course, ever). Search only learns how many tee sets exist, not their holes.
  if (hydrateCourseId) {
    if (!apiKey) return json({ error: 'Course data is unavailable right now.' }, 502);
    try {
      return json({ teeSets: await hydrateCourse(admin, apiKey, hydrateCourseId) });
    } catch (e) {
      console.error('hydrate failed', hydrateCourseId, e);
      return json({ error: e instanceof Error ? e.message : 'Could not load tee sets.' }, 502);
    }
  }

  if (query.length < 3) return json({ courses: [], source: 'none' });

  const normalized = normalizeQuery(query);

  try {
    const local = await searchLocal(admin, query, userId);

    // Already asked the vendor this, or there's no key to ask with: the cache is it.
    if (!apiKey || (await wasRecentlyFetched(admin, normalized))) {
      return json({ courses: local, source: 'cache' });
    }

    const vendorCourses = await fetchVendor(apiKey, query);
    await markFetched(admin, normalized);
    for (const vendorCourse of vendorCourses.slice(0, 15)) {
      try {
        await upsertCourse(admin, vendorCourse);
      } catch (e) {
        // One bad course must not sink the whole search.
        console.error('upsert failed', vendorCourse.id, e);
      }
    }

    const refreshed = await searchLocal(admin, query, userId);
    return json({ courses: refreshed, source: vendorCourses.length > 0 ? 'vendor' : 'cache' });
  } catch (e) {
    console.error('course-search failed', e);
    const message = e instanceof Error ? e.message : 'Course search failed.';
    return json({ error: message }, 502);
  }
});
