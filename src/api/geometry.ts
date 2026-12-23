import {
  buildCourseGeometry,
  type CourseGeometry,
  type CrowdCentreRow,
  type FeatureRow,
  type GeometryStatus,
} from '../geo/courseGeometry';
import type { ElevationGrid } from '../geo/elevation';
import type { CourseGreens, GreenGrid } from '../geo/greenSurface';
import { supabase } from '../lib/supabase';

type GeometryResponse = {
  status?: GeometryStatus;
  fetched_at?: string | null;
  features?: FeatureRow[];
  error?: string;
};

const STATUSES: readonly GeometryStatus[] = ['OK', 'EMPTY', 'MISMATCH', 'ERROR', 'NO_LOCATION'];

/**
 * A course's greens, tees and hazards (gps-and-social-spec.md A1).
 *
 * Geometry goes through the `course-geometry` Edge Function, which caches what
 * OpenStreetMap has and fetches only when that cache is stale. The crowd's green
 * centres are derived on every call by `green_centres()`; they change as golfers
 * mark greens, and they are a few rows.
 *
 * Needs network, like everything else that happens before a round starts (§5.3).
 * During the round the result is read from the on-device copy (`geometryStore`).
 */
export async function fetchCourseGeometry(courseId: string): Promise<CourseGeometry> {
  const [fn, crowd] = await Promise.all([
    supabase.functions.invoke<GeometryResponse>('course-geometry', { body: { courseId } }),
    supabase.rpc('green_centres', { p_course_id: courseId }),
  ]);

  if (fn.error) throw fn.error;
  if (fn.data?.error) throw new Error(fn.data.error);

  const status = fn.data?.status && STATUSES.includes(fn.data.status) ? fn.data.status : 'ERROR';
  // The crowd is a fallback; failing to read it must not cost the golfer the OSM greens.
  const crowdRows: CrowdCentreRow[] = crowd.error
    ? []
    : (crowd.data ?? []).map((r) => ({ hole_number: r.hole_number, lat: r.lat, lng: r.lng, source: r.source }));

  return buildCourseGeometry({
    courseId,
    status,
    fetchedAt: fn.data?.fetched_at ?? null,
    features: fn.data?.features ?? [],
    crowd: crowdRows,
  });
}

type ElevationResponse = {
  status?: 'OK' | 'NONE';
  grid?: (Omit<ElevationGrid, 'courseId' | 'baseDm'> & { base_dm: number }) | null;
  error?: string;
};

/** Ground heights over a course (A5), or null where USGS has none: outside the US. */
export async function fetchElevation(courseId: string): Promise<ElevationGrid | null> {
  const { data, error } = await supabase.functions.invoke<ElevationResponse>('course-elevation', {
    body: { courseId },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  if (!data?.grid) return null;
  const { base_dm, ...grid } = data.grid;
  return { ...grid, courseId, baseDm: base_dm };
}

type GreensResponse = {
  greens?: (Omit<GreenGrid, 'holeNumber' | 'baseCm'> & { hole_number: number; base_cm: number })[];
  error?: string;
};

/**
 * The fine ground under each green (A6). A green nobody has surveyed finely comes back with
 * no heights. The first golfer at a course waits about 20 s for this, so ask well ahead.
 */
export async function fetchCourseGreens(courseId: string): Promise<CourseGreens | null> {
  const { data, error } = await supabase.functions.invoke<GreensResponse>('course-elevation', {
    body: { courseId, greens: true },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  if (!data?.greens?.length) return null;
  return {
    courseId,
    greens: data.greens.map(({ hole_number, base_cm, ...grid }) => ({ ...grid, holeNumber: hole_number, baseCm: base_cm })),
  };
}

/** Postgres refused it, not the network: retrying would never succeed. */
export class GreenMarkRejected extends Error {}

/**
 * "I'm on the green" (A1). Raw crowd input, idempotent on the client-generated id —
 * a retry after a dropped connection is a no-op, not a second mark.
 *
 * The server accepts a mark only during an in-progress round at that course.
 */
export async function submitGreenMark(input: {
  id: string;
  courseId: string;
  holeNumber: number;
  userId: string;
  lat: number;
  lng: number;
  accuracyM: number;
}): Promise<void> {
  const { error } = await supabase.from('green_marks').upsert(
    {
      id: input.id,
      course_id: input.courseId,
      hole_number: input.holeNumber,
      user_id: input.userId,
      lat: input.lat,
      lng: input.lng,
      accuracy_m: input.accuracyM,
    },
    { onConflict: 'id', ignoreDuplicates: true },
  );
  if (!error) return;
  // 42501: RLS said no (round no longer in progress). 23xxx: a constraint said no.
  if (error.code === '42501' || error.code?.startsWith('23')) throw new GreenMarkRejected(error.message);
  throw error;
}
