import { supabase } from '../lib/supabase';
import type { LocalHole } from '../round/types';
import { requireUserId } from './session';
import type {
  ApproachShot,
  Course,
  HoleCount,
  HoleTracking,
  MissReason,
  Nine,
  PositionSource,
  PuttShot,
  RecoveryShot,
  RoundSummary,
  RoundVisibility,
  Shot,
  ShortGameShot,
  TeeShot,
} from '../types/domain';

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
  /** All three or none — the table refuses half a position. */
  start_lat: number | null;
  start_lng: number | null;
  start_accuracy_m: number | null;
  /** NULL when there is no position. A position sent without one is not stored. */
  start_source: PositionSource | null;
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
    start_lat: shot.startPosition?.lat ?? null,
    start_lng: shot.startPosition?.lng ?? null,
    start_accuracy_m: shot.startPosition?.accuracyM ?? null,
    start_source: shot.startPosition?.source ?? null,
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
    miss_reason: hole.missReason ?? null,
    // The green this round measures to (§4). The server stores it only if the hole
    // has none yet, so sending it on every sync is harmless and self-healing.
    ...(hole.green ? { green_lat: hole.green.lat, green_lng: hole.green.lng } : {}),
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

/**
 * Marks every hole with no shots and no score as SKIPPED (phase 10 §2.3).
 * Resolves to the number of holes that changed.
 */
export async function skipUnplayedHoles(roundId: string): Promise<number> {
  const { data, error } = await supabase.rpc('skip_unplayed_holes', { p_round_id: roundId });
  if (error) throw error;
  return data ?? 0;
}

/**
 * Converts a round between 9 and 18 holes (phase 10 §2.2). The RPC refuses to drop
 * a hole carrying shots or a score, so a bad call fails loudly rather than quietly
 * deleting a nine the golfer played.
 */
export async function setRoundHoleCount(
  roundId: string,
  holeCount: HoleCount,
  startingNine: Nine | null,
): Promise<void> {
  const { error } = await supabase.rpc('set_round_hole_count', {
    p_round_id: roundId,
    p_hole_count: holeCount,
    // Same reason as start_round: the generated arg type is optional rather than
    // nullable, so omitting it lets the function's own `default null` apply.
    p_starting_nine: startingNine ?? undefined,
  });
  if (error) throw error;
}

export async function deleteRound(roundId: string): Promise<void> {
  const { error } = await supabase.from('rounds').delete().eq('id', roundId);
  if (error) throw error;
}

/** Per-round override of the golfer's default (§30). Shots stay private either way. */
export async function setRoundVisibility(roundId: string, visibility: RoundVisibility): Promise<void> {
  const { error } = await supabase.from('rounds').update({ visibility }).eq('id', roundId);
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
  visibility: RoundVisibility;
  group_id: string | null;
  round_holes: { hole_number: number; par: number; score: number | null; putts: number | null }[];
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
    visibility: row.visibility,
    groupId: row.group_id,
    score: scored.length > 0 ? score : null,
    toPar: scored.length > 0 ? score - parPlayed : null,
    putts: puttRows.length > 0 ? putts : null,
    holesScored: scored.length,
    // The rounds list draws each round as a scorecard strip, so it needs the shape of
    // the round and not just its total. These rows were already being fetched to
    // compute the total — carrying `hole_number` through costs one more column and no
    // extra round trip.
    holes: [...row.round_holes]
      .sort((a, b) => a.hole_number - b.hole_number)
      .map((h) => ({ holeNumber: h.hole_number, par: h.par, score: h.score })),
  };
}

const ROUND_SELECT =
  'id, played_at, course_id, tee_set_id, course_name, tee_set_name, hole_count, starting_nine, status, notes, visibility, group_id, round_holes (hole_number, par, score, putts)';

/**
 * The golfer's own rounds, newest first.
 *
 * Pinned to the caller's id explicitly: since Phase 15 the rounds policy also admits
 * friends' finished rounds, so "every round I can read" is no longer "my rounds".
 */
export async function fetchRounds(limit = 50): Promise<RoundSummary[]> {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('rounds')
    .select(ROUND_SELECT)
    .eq('user_id', userId)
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
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('rounds')
    .select(
      'course_id, played_at, courses (id, name, facility_name, city, state, country, latitude, longitude, source, external_id)',
    )
    .eq('user_id', userId)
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

// --- round detail (Phase 5) ---------------------------------------------------

type ShotRow = {
  id: string;
  shot_number: number;
  purpose: string;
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
  start_lat: number | null;
  start_lng: number | null;
  start_accuracy_m: number | null;
  start_source: PositionSource | null;
};

/**
 * Rebuilds the `Shot` discriminated union from a flat row.
 *
 * The DB's per-purpose CHECK constraints guarantee the required fields are present,
 * so the non-null assertions here are backed by the schema rather than by hope —
 * but a row that somehow violates them yields null and is skipped, not crashed on.
 */
function rowToShot(row: ShotRow): Shot | null {
  const base = {
    id: row.id,
    shotNumber: row.shot_number,
    penaltyStrokes: row.penalty_strokes,
    // Carried through so an edit in Round Detail — which re-syncs the whole hole —
    // writes the position back rather than dropping it (A4).
    startPosition:
      row.start_lat !== null && row.start_lng !== null && row.start_accuracy_m !== null
        ? { lat: row.start_lat, lng: row.start_lng, accuracyM: row.start_accuracy_m, source: row.start_source }
        : null,
  };

  switch (row.purpose) {
    case 'TEE':
      if (!row.club || !row.drive_direction || !row.drive_quality) return null;
      return {
        ...base,
        purpose: 'TEE',
        club: row.club as TeeShot['club'],
        driveDirection: row.drive_direction as TeeShot['driveDirection'],
        driveQuality: row.drive_quality as TeeShot['driveQuality'],
        fairway: row.fairway ?? false,
        playable: row.playable ?? false,
        girOpportunity: row.gir_opportunity ?? false,
      };
    case 'ATTACK_GREEN':
      if (!row.club || !row.approach_result) return null;
      return {
        ...base,
        purpose: 'ATTACK_GREEN',
        club: row.club as ApproachShot['club'],
        approachResult: row.approach_result as ApproachShot['approachResult'],
        proximityFeet: row.proximity_feet,
        decisionError: row.decision_error ?? false,
        executionError: row.execution_error ?? false,
      };
    case 'RECOVERY':
      if (!row.club) return null;
      return { ...base, purpose: 'RECOVERY', club: row.club as RecoveryShot['club'] };
    case 'SHORT_GAME':
      if (!row.club || !row.short_game_type) return null;
      return {
        ...base,
        purpose: 'SHORT_GAME',
        club: row.club as ShortGameShot['club'],
        shortGameType: row.short_game_type as ShortGameShot['shortGameType'],
        proximityFeet: row.proximity_feet,
        decisionError: row.decision_error ?? false,
        executionError: row.execution_error ?? false,
      };
    case 'PUTT':
      if (!row.club || !row.putt_bucket || row.made === null) return null;
      return {
        ...base,
        purpose: 'PUTT',
        club: row.club as PuttShot['club'],
        puttBucket: row.putt_bucket as PuttShot['puttBucket'],
        puttDistanceFeet: row.putt_distance_feet,
        made: row.made,
      };
    default:
      return null;
  }
}

export type RoundDetailHole = {
  id: string;
  holeNumber: number;
  par: number;
  yardage: number | null;
  handicap: number | null;
  score: number | null;
  putts: number | null;
  trackingMode: HoleTracking;
  shots: Shot[];
  /** The green this round measured to; null when there wasn't one. */
  green: { lat: number; lng: number } | null;
  /** What the golfer said cost them the hole; null when unanswered. */
  missReason: MissReason | null;
};

export type RoundDetail = {
  round: RoundSummary;
  holes: RoundDetailHole[];
};

export async function fetchRoundDetail(roundId: string): Promise<RoundDetail | null> {
  const round = await fetchRound(roundId);
  if (!round) return null;

  const { data, error } = await supabase
    .from('round_holes')
    // One string literal, not a concatenation — PostgREST's generated types are
    // inferred from the literal, and splitting it collapses them to `unknown`.
    .select(
      'id, hole_number, par, yardage, handicap, score, putts, tracking_mode, green_lat, green_lng, hole_miss_reasons (reason), shots (id, shot_number, purpose, club, drive_direction, drive_quality, fairway, playable, gir_opportunity, penalty_strokes, approach_result, proximity_feet, decision_error, execution_error, short_game_type, putt_bucket, putt_distance_feet, made, start_lat, start_lng, start_accuracy_m, start_source)',
    )
    .eq('round_id', roundId)
    .order('hole_number', { ascending: true });

  if (error) throw error;

  const holes: RoundDetailHole[] = (data ?? []).map((row) => ({
    id: row.id,
    holeNumber: row.hole_number,
    par: row.par,
    yardage: row.yardage,
    handicap: row.handicap,
    score: row.score,
    putts: row.putts,
    trackingMode: row.tracking_mode as HoleTracking,
    shots: (row.shots ?? [])
      .map((s) => rowToShot(s as ShotRow))
      .filter((s): s is Shot => s !== null)
      .sort((a, b) => a.shotNumber - b.shotNumber),
    green: row.green_lat !== null && row.green_lng !== null ? { lat: row.green_lat, lng: row.green_lng } : null,
    missReason: row.hole_miss_reasons?.reason ?? null,
  }));

  return { round, holes };
}

/**
 * Edits to a finished round go through the same atomic per-hole path as a live
 * round (§3.3 G), so the score trigger stays the single owner of `score`/`putts`.
 */
export async function saveRoundHoleShots(
  roundId: string,
  hole: Pick<RoundDetailHole, 'holeNumber' | 'trackingMode' | 'shots'> & {
    quickScore?: number | null;
    quickPutts?: number | null;
    /** Left out, the answer on file stays. */
    missReason?: MissReason | null;
  },
): Promise<void> {
  const { error } = await supabase.rpc('sync_round_hole', {
    p_round_id: roundId,
    p_hole: {
      hole_number: hole.holeNumber,
      tracking_mode: hole.trackingMode,
      quick_score: hole.quickScore ?? null,
      quick_putts: hole.quickPutts ?? null,
      shots: hole.trackingMode === 'FULL' ? hole.shots.map(shotToPayload) : [],
      ...(hole.missReason !== undefined ? { miss_reason: hole.missReason } : {}),
    },
  });
  if (error) throw error;
}
