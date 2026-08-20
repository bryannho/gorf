import { supabase } from '../lib/supabase';
import type { LocalHole } from '../round/types';
import type { Course, HoleCount, Nine, RoundSummary, Shot } from '../types/domain';

/** The wire shape `sync_round_hole()` expects (snake_case, NULL where inapplicable). */
type ShotPayload = {
  id: string;
  shot_number: number;
  purpose: Shot['purpose'];
  club: string | null;
  drive_direction: string | null;
  drive_quality: string | null;
  fairway: boolean | null;
  playable: boolean | null;
  gir_opportunity: boolean | null;
  penalty_strokes: number;
  approach_result: string | null;
  proximity_feet: number | null;
  decision_error: boolean | null;
  execution_error: boolean | null;
  short_game_type: string | null;
  putt_bucket: string | null;
  putt_distance_feet: number | null;
  made: boolean | null;
};

/**
 * Maps one local shot to its row. Fields that don't apply to the purpose stay NULL —
 * the DB check constraints enforce this, and the analytics denominators depend on it.
 */
export function shotToPayload(shot: Shot): ShotPayload {
  const base = {
    id: shot.id,
    shot_number: shot.shotNumber,
    purpose: shot.purpose,
    club: null as string | null,
    drive_direction: null as string | null,
    drive_quality: null as string | null,
    fairway: null as boolean | null,
    playable: null as boolean | null,
    gir_opportunity: null as boolean | null,
    penalty_strokes: shot.penaltyStrokes,
    approach_result: null as string | null,
    proximity_feet: null as number | null,
    decision_error: null as boolean | null,
    execution_error: null as boolean | null,
    short_game_type: null as string | null,
    putt_bucket: null as string | null,
    putt_distance_feet: null as number | null,
    made: null as boolean | null,
  };

  switch (shot.purpose) {
    case 'TEE':
      return {
        ...base,
        club: shot.club,
        drive_direction: shot.driveDirection,
        drive_quality: shot.driveQuality,
        fairway: shot.fairway,
        playable: shot.playable,
        gir_opportunity: shot.girOpportunity,
      };
    case 'ATTACK_GREEN':
      return {
        ...base,
        club: shot.club,
        approach_result: shot.approachResult,
        gir_opportunity: shot.girOpportunity,
        proximity_feet: shot.proximityFeet,
        decision_error: shot.decisionError,
        execution_error: shot.executionError,
      };
    case 'RECOVERY':
      return { ...base, club: shot.club };
    case 'SHORT_GAME':
      return {
        ...base,
        club: shot.club,
        short_game_type: shot.shortGameType,
        proximity_feet: shot.proximityFeet,
        decision_error: shot.decisionError,
        execution_error: shot.executionError,
      };
    case 'PUTT':
      return {
        ...base,
        club: shot.club,
        putt_bucket: shot.puttBucket,
        putt_distance_feet: shot.puttDistanceFeet,
        made: shot.made,
      };
  }
}

export function holeToPayload(hole: LocalHole) {
  return {
    hole_number: hole.holeNumber,
    tracking_mode: hole.trackingMode,
    quick_score: hole.quickScore,
    quick_putts: hole.quickPutts,
    shots: hole.trackingMode === 'FULL' ? hole.shots.map(shotToPayload) : [],
  };
}

export async function startRound(params: {
  courseId: string;
  teeSetId: string;
  holeCount: HoleCount;
  startingNine: Nine | null;
  playedAt?: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('start_round', {
    p_course_id: params.courseId,
    p_tee_set_id: params.teeSetId,
    p_hole_count: params.holeCount,
    // The generated arg type is optional rather than nullable; omitting it
    // lets the function's own `default null` apply for 18-hole rounds.
    p_starting_nine: params.startingNine ?? undefined,
    p_played_at: params.playedAt ?? new Date().toISOString(),
  });

  if (error) throw error;
  if (!data) throw new Error('Could not start that round.');
  return data;
}

/** §3.3 G — a hole's entire shot list, replaced in one transaction. */
export async function syncRoundHole(roundId: string, hole: LocalHole): Promise<void> {
  const { error } = await supabase.rpc('sync_round_hole', {
    p_round_id: roundId,
    p_hole: holeToPayload(hole),
  });
  if (error) throw error;
}

export async function completeRound(roundId: string): Promise<void> {
  const { error } = await supabase.rpc('complete_round', { p_round_id: roundId });
  if (error) throw error;
}

export async function deleteRound(roundId: string): Promise<void> {
  const { error } = await supabase.from('rounds').delete().eq('id', roundId);
  if (error) throw error;
}

export async function updateRoundNotes(roundId: string, notes: string): Promise<void> {
  const { error } = await supabase
    .from('rounds')
    .update({ notes: notes.trim() === '' ? null : notes.trim() })
    .eq('id', roundId);
  if (error) throw error;
}

type RoundRow = {
  id: string;
  played_at: string;
  course_id: string | null;
  tee_set_id: string | null;
  course_name: string;
  tee_set_name: string;
  hole_count: number;
  starting_nine: string | null;
  status: string;
  notes: string | null;
  round_holes: { par: number; score: number | null; putts: number | null }[];
};

function toRoundSummary(row: RoundRow): RoundSummary {
  const scored = row.round_holes.filter((h) => h.score !== null);
  const score = scored.reduce((sum, h) => sum + (h.score ?? 0), 0);
  const parPlayed = scored.reduce((sum, h) => sum + h.par, 0);
  const puttRows = row.round_holes.filter((h) => h.putts !== null);
  const putts = puttRows.reduce((sum, h) => sum + (h.putts ?? 0), 0);

  return {
    id: row.id,
    playedAt: row.played_at,
    courseId: row.course_id,
    teeSetId: row.tee_set_id,
    courseName: row.course_name,
    teeSetName: row.tee_set_name,
    holeCount: row.hole_count === 9 ? 9 : 18,
    startingNine: row.starting_nine === 'FRONT' || row.starting_nine === 'BACK' ? row.starting_nine : null,
    status: row.status === 'COMPLETED' ? 'COMPLETED' : 'IN_PROGRESS',
    notes: row.notes,
    score: scored.length > 0 ? score : null,
    toPar: scored.length > 0 ? score - parPlayed : null,
    putts: puttRows.length > 0 ? putts : null,
    holesScored: scored.length,
  };
}

const ROUND_SELECT =
  'id, played_at, course_id, tee_set_id, course_name, tee_set_name, hole_count, starting_nine, status, notes, round_holes (par, score, putts)';

export async function fetchRounds(limit = 50): Promise<RoundSummary[]> {
  const { data, error } = await supabase
    .from('rounds')
    .select(ROUND_SELECT)
    .order('played_at', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data ?? []).map((row) => toRoundSummary(row as RoundRow));
}

export async function fetchRound(roundId: string): Promise<RoundSummary | null> {
  const { data, error } = await supabase
    .from('rounds')
    .select(ROUND_SELECT)
    .eq('id', roundId)
    .maybeSingle();

  if (error) throw error;
  return data ? toRoundSummary(data as RoundRow) : null;
}

/** Courses the golfer has actually played, newest first (§4 "recent courses first"). */
export async function fetchRecentCourses(limit = 8): Promise<Course[]> {
  const { data, error } = await supabase
    .from('rounds')
    .select(
      'course_id, played_at, courses (id, name, facility_name, city, state, country, latitude, longitude, source, external_id)',
    )
    .not('course_id', 'is', null)
    .order('played_at', { ascending: false })
    .limit(50);

  if (error) throw error;

  const seen = new Set<string>();
  const out: Course[] = [];
  for (const row of data ?? []) {
    const course = row.courses;
    if (!course || seen.has(course.id)) continue;
    seen.add(course.id);
    out.push({
      id: course.id,
      name: course.name,
      facilityName: course.facility_name,
      city: course.city,
      state: course.state,
      country: course.country,
      latitude: course.latitude,
      longitude: course.longitude,
      source: course.source,
      externalId: course.external_id,
    });
    if (out.length >= limit) break;
  }
  return out;
}
