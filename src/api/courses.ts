import { supabase } from '../lib/supabase';
import type { Course, TeeSet, TeeSetHole } from '../types/domain';

type CourseSearchResponse = {
  courses?: {
    id: string;
    name: string;
    facility_name: string | null;
    city: string | null;
    state: string | null;
    country: string | null;
    source: string;
    external_id: string | null;
  }[];
  source?: 'cache' | 'vendor' | 'none';
  error?: string;
};

export type CourseSearchResult = {
  courses: Course[];
  /** Where the rows came from — surfaced as a subtle hint, not a blocking state. */
  origin: 'cache' | 'vendor' | 'none';
};

/**
 * Course search always goes through the Edge Function so the vendor key stays
 * server-side and every result is cached locally on the way back (§4).
 */
export async function searchCourses(query: string): Promise<CourseSearchResult> {
  const { data, error } = await supabase.functions.invoke<CourseSearchResponse>('course-search', {
    body: { q: query },
  });

  if (error) throw error;
  if (data?.error) throw new Error(data.error);

  return {
    courses: (data?.courses ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      facilityName: row.facility_name,
      city: row.city,
      state: row.state,
      country: row.country,
      latitude: null,
      longitude: null,
      source: row.source,
      externalId: row.external_id,
    })),
    origin: data?.source ?? 'none',
  };
}

export async function fetchCourse(courseId: string): Promise<Course | null> {
  const { data, error } = await supabase
    .from('courses')
    .select('id, name, facility_name, city, state, country, latitude, longitude, source, external_id')
    .eq('id', courseId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return {
    id: data.id,
    name: data.name,
    facilityName: data.facility_name,
    city: data.city,
    state: data.state,
    country: data.country,
    latitude: data.latitude,
    longitude: data.longitude,
    source: data.source,
    externalId: data.external_id,
  };
}

/**
 * Fills in a course's tee sets on first use. Course search only learns how many
 * tee sets a course has — the per-hole pars come from a second vendor call, made
 * once per course and cached (§4). Returns the tee-set count now on file.
 */
export async function hydrateCourseTees(courseId: string): Promise<number> {
  const { data, error } = await supabase.functions.invoke<{ teeSets?: number; error?: string }>(
    'course-search',
    { body: { courseId } },
  );

  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data?.teeSets ?? 0;
}

export type TeeSetWithGender = TeeSet & { gender: 'MALE' | 'FEMALE' | 'UNSPECIFIED'; holeCount: number };

export async function fetchTeeSets(courseId: string): Promise<TeeSetWithGender[]> {
  const { data, error } = await supabase
    .from('tee_sets')
    .select('id, course_id, name, color, gender, yardage, course_rating, slope_rating, par, hole_count')
    .eq('course_id', courseId)
    .order('yardage', { ascending: false, nullsFirst: false });

  if (error) throw error;

  return (data ?? []).map((row) => ({
    id: row.id,
    courseId: row.course_id,
    name: row.name,
    color: row.color,
    yardage: row.yardage,
    courseRating: row.course_rating === null ? null : Number(row.course_rating),
    slopeRating: row.slope_rating,
    par: row.par,
    gender: row.gender === 'MALE' || row.gender === 'FEMALE' ? row.gender : 'UNSPECIFIED',
    holeCount: row.hole_count,
  }));
}

export async function fetchTeeSetHoles(teeSetId: string): Promise<TeeSetHole[]> {
  const { data, error } = await supabase
    .from('tee_set_holes')
    .select('id, tee_set_id, hole_number, par, yardage, handicap')
    .eq('tee_set_id', teeSetId)
    .order('hole_number', { ascending: true });

  if (error) throw error;

  return (data ?? []).map((row) => ({
    id: row.id,
    teeSetId: row.tee_set_id,
    holeNumber: row.hole_number,
    par: row.par,
    yardage: row.yardage,
    handicap: row.handicap,
  }));
}

export type ManualHoleInput = {
  hole_number: number;
  par: number;
  yardage: number | null;
  handicap: number | null;
};

export async function createManualCourse(input: {
  name: string;
  city: string;
  state: string;
  teeSetName: string;
  holes: ManualHoleInput[];
}): Promise<string> {
  const { data, error } = await supabase.rpc('create_manual_course', {
    p_name: input.name,
    p_city: input.city,
    p_state: input.state,
    p_tee_set_name: input.teeSetName,
    p_holes: input.holes,
  });

  if (error) throw error;
  if (!data) throw new Error('Could not create that course.');
  return data;
}
