import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {
  fetchCourseGeometry,
  fetchCourseGreens,
  fetchElevation,
  GreenMarkRejected,
  submitGreenMark,
} from '../api/geometry';
import { holeGeometry, newerGeometry, type CourseGeometry, type GreenCentre } from '../geo/courseGeometry';
import { coversCourse, type ElevationGrid } from '../geo/elevation';
import { coversGreens, type CourseGreens } from '../geo/greenSurface';
import { isUsable, stepTeeWatch, teeSpot, watchTee } from '../geo/teeWatch';
import { greenYardages, type Fix } from '../geo/yardage';
import { useActiveRound } from '../hooks/useActiveRound';
import { useAuth } from '../hooks/useAuth';
import { useCourseGround, type GroundSource } from '../hooks/useCourseGround';
import { useNetwork } from '../hooks/useNetwork';
import { usePlaysLikeSetting } from '../hooks/usePlaysLikeSetting';
import { setRoundActivityMiddle } from '../live-activity';
import { loadCourseGreens, loadElevation, saveCourseGreens, saveElevation } from '../location/elevationStore';
import { loadCourseGeometry, saveCourseGeometry } from '../location/geometryStore';
import {
  ensureLocationPermission,
  watchFixes,
  type LocationPermission,
  type StopWatching,
} from '../location/watcher';
import { unsyncedGreenMarks } from '../round/activeRoundReducer';

type RoundGeoValue = {
  /** The latest fix, or null before the first one (or with location off). */
  fix: Fix | null;
  permission: LocationPermission;
  /** The course map, from the phone or the server. Null until either answers. */
  geometry: CourseGeometry | null;
  /** Set when the course map couldn't be had: it failed, or is being asked for again. */
  mapTrouble: 'FAILED' | 'RETRYING' | null;
  retryMap: () => void;
  /** The ground under it, for "plays like". Null when unknown, and when that's turned off. */
  elevation: ElevationGrid | null;
  /** The fine ground under each green, for the heatmap. Null on the same terms. */
  greens: CourseGreens | null;
};

const ELEVATION: GroundSource<ElevationGrid> = {
  label: 'elevation',
  load: loadElevation,
  save: saveElevation,
  fetch: fetchElevation,
  covers: coversCourse,
};
const GREENS: GroundSource<CourseGreens> = {
  label: 'greens',
  load: loadCourseGreens,
  save: saveCourseGreens,
  fetch: fetchCourseGreens,
  covers: coversGreens,
};

/** How often to ask again for a map that failed. The servers behind it are free and shared. */
const MAP_RETRY_MS = 15 * 60 * 1000;

export const RoundGeoContext = createContext<RoundGeoValue | null>(null);

/**
 * Location and course geometry for the round in progress (gps-and-social-spec.md A2).
 *
 * The watcher's life is the round's life: it starts when a round exists and stops
 * the moment it does not — finished, discarded, or never begun. A golfer browsing
 * their stats mid-round ("keep for later") is still on the course, so it keeps
 * running then, exactly as the Lock Screen banner does.
 *
 * It also notices where the golfer teed off (A4). None of this adds a tap to logging a
 * shot (§5).
 */
export function RoundGeoProvider({ children }: { children: ReactNode }) {
  const { round, dispatch } = useActiveRound();
  const { session } = useAuth();
  const { isOnline } = useNetwork();

  const active = round !== null;
  const courseId = round?.meta.courseId ?? null;

  const [fix, setFix] = useState<Fix | null>(null);
  const [permission, setPermission] = useState<LocationPermission>('undetermined');
  const [geometry, setGeometry] = useState<CourseGeometry | null>(null);

  // --- the watcher -------------------------------------------------------------
  useEffect(() => {
    if (!active) {
      setFix(null);
      return;
    }
    let stop: StopWatching | null = null;
    let cancelled = false;

    void (async () => {
      const granted = await ensureLocationPermission();
      if (cancelled) return;
      setPermission(granted);
      if (granted !== 'granted') return;
      try {
        const unsubscribe = await watchFixes(setFix);
        if (cancelled) unsubscribe();
        else stop = unsubscribe;
      } catch (e) {
        if (__DEV__) console.warn('[location] watcher failed to start', e);
      }
    })();

    return () => {
      cancelled = true;
      stop?.();
    };
  }, [active]);

  // --- the course map ----------------------------------------------------------
  // On-device copy first, so a relaunch mid-round has greens before the network
  // answers (or when it never does); then the server once per round, which is how
  // a newly mapped green or a fresh crowd mark reaches the phone. A failure is asked
  // about again, on a tap or every `MAP_RETRY_MS`.
  const fetchedFor = useRef<string | null>(null);
  const currentCourse = useRef(courseId);
  currentCourse.current = courseId;
  const [request, setRequest] = useState<'IDLE' | 'LOADING' | 'FAILED'>('IDLE');
  const [retries, setRetries] = useState(0);
  useEffect(() => {
    if (!courseId) {
      setGeometry(null);
      fetchedFor.current = null;
      setRequest('IDLE');
      setRetries(0);
      return;
    }
    let cancelled = false;
    // A new round at another course must not measure to the last course's greens.
    setGeometry((g) => (g?.courseId === courseId ? g : null));
    void loadCourseGeometry(courseId).then((stored) => {
      // The server's answer may already be here; it is newer than the stored copy.
      if (!cancelled && stored) setGeometry((g) => (g?.courseId === courseId ? newerGeometry(stored, g) : stored));
    });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  useEffect(() => {
    if (!courseId || !isOnline || !session || fetchedFor.current === courseId) return;
    fetchedFor.current = courseId;
    setRequest('LOADING');
    // Checked against the round, not this effect: a refreshed session re-runs the effect
    // mid-request, and the re-run leaves the asking to this one.
    const stillHere = () => currentCourse.current === courseId;
    fetchCourseGeometry(courseId)
      .then((fresh) => {
        if (!stillHere()) return;
        setGeometry((g) => newerGeometry(g, fresh));
        setRequest(fresh.status === 'ERROR' ? 'FAILED' : 'IDLE');
        if (fresh.status !== 'ERROR') void saveCourseGeometry(fresh);
      })
      .catch((e) => {
        if (__DEV__) console.warn('[geometry] fetch failed', e);
        if (!stillHere()) return;
        // Asked again on the next reconnect too; until then the stored copy (if any) serves.
        fetchedFor.current = null;
        setRequest('FAILED');
      });
  }, [courseId, isOnline, session, retries]);

  const retryMap = useCallback(() => {
    fetchedFor.current = null;
    setRetries((n) => n + 1);
  }, []);
  useEffect(() => {
    if (request !== 'FAILED' || !isOnline) return;
    const timer = setTimeout(retryMap, MAP_RETRY_MS);
    return () => clearTimeout(timer);
  }, [request, isOnline, retryMap]);

  // With a map on the phone, a failed refresh is nothing the golfer needs to hear about.
  const noMap = geometry === null || geometry.status === 'ERROR';
  const mapTrouble =
    !noMap ? null : request === 'FAILED' ? 'FAILED' : request === 'LOADING' && retries > 0 ? 'RETRYING' : null;

  // --- the ground ----------------------------------------------------------------
  // For "plays like" (A5) and the green heatmap (A6), and wanted only when slope is on. Two
  // requests, because the greens are the slower one and yardages shouldn't wait for them.
  // Both start with the round, so the greens are here well before anyone reaches one.
  const [playsLikeOn] = usePlaysLikeSetting();
  const elevation = useCourseGround(ELEVATION, { courseId, geometry, enabled: playsLikeOn });
  const greens = useCourseGround(GREENS, { courseId, geometry, enabled: playsLikeOn });

  // --- the snapshot ------------------------------------------------------------
  // Each hole measures to one green centre for the whole round (§4). The reducer
  // fills only holes that have none, so this can run whenever the map changes.
  const holeNumbers = useMemo(() => (round ? Object.keys(round.holes).map(Number) : []), [round]);
  const missingGreens = useMemo(
    () => (round ? holeNumbers.filter((n) => !round.holes[n]?.green) : []),
    [round, holeNumbers],
  );
  useEffect(() => {
    if (!geometry || missingGreens.length === 0) return;
    const centres: Record<number, GreenCentre> = {};
    for (const n of missingGreens) {
      const centre = holeGeometry(geometry, n)?.greenCentre;
      if (centre) centres[n] = centre;
    }
    if (Object.keys(centres).length > 0) dispatch({ type: 'SET_GREEN_CENTRES', centres });
  }, [geometry, missingGreens, dispatch]);

  // --- the tee -----------------------------------------------------------------
  // Kept up here, not on the tracker, so it carries on while the golfer is elsewhere in
  // the app or the phone is in their pocket. Stops once a ball has been marked down the
  // hole: walking back past the tee isn't teeing off.
  const hole = round ? round.holes[round.currentHole] : undefined;
  const teeWatch = useRef(watchTee(0));
  useEffect(() => {
    if (!fix || !hole) return;
    if (teeWatch.current.holeNumber !== hole.holeNumber) teeWatch.current = watchTee(hole.holeNumber);
    const downTheHole = hole.shots.length > 1 || Object.keys(hole.starts ?? {}).some((n) => Number(n) > 1);
    const tees = holeGeometry(geometry, hole.holeNumber)?.tees ?? [];
    if (downTheHole || tees.length === 0) return;

    teeWatch.current = stepTeeWatch(teeWatch.current, fix, tees);
    const spot = teeSpot(teeWatch.current);
    const known = hole.starts?.[1];
    if (!spot || !isUsable(spot) || (known?.lat === spot.lat && known.lng === spot.lng)) return;
    dispatch({
      type: 'SET_START',
      holeNumber: hole.holeNumber,
      startNumber: 1,
      position: { lat: spot.lat, lng: spot.lng, accuracyM: spot.accuracyM, source: 'TEE' },
    });
    // The hole is read, not watched: only a new fix can move the tee.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fix, geometry, hole?.holeNumber]);

  // --- green marks outbox ------------------------------------------------------
  const marks = useMemo(() => (round ? unsyncedGreenMarks(round) : []), [round]);
  const sending = useRef(false);
  useEffect(() => {
    if (!round || marks.length === 0 || !isOnline || !session || sending.current) return;
    sending.current = true;
    const roundCourse = round.meta.courseId;
    void (async () => {
      for (const mark of marks) {
        try {
          await submitGreenMark({ ...mark, courseId: roundCourse, userId: session.user.id });
          dispatch({ type: 'GREEN_MARK_SYNCED', holeNumber: mark.holeNumber, markId: mark.id });
        } catch (e) {
          // Refused outright (the round ended first): drop it — the local snapshot
          // already serves this round. Anything else is the network; retry later.
          if (e instanceof GreenMarkRejected) {
            dispatch({ type: 'GREEN_MARK_SYNCED', holeNumber: mark.holeNumber, markId: mark.id });
          }
        }
      }
      sending.current = false;
    })();
  }, [round, marks, isOnline, session, dispatch]);

  // --- the Lock Screen ---------------------------------------------------------
  const currentGreen = round ? round.holes[round.currentHole]?.green ?? null : null;
  const middle = greenYardages(fix, currentGreen, []).middle;
  useEffect(() => {
    setRoundActivityMiddle(active ? middle : null);
  }, [active, middle]);

  const value = useMemo<RoundGeoValue>(
    () => ({ fix, permission, geometry, mapTrouble, retryMap, elevation, greens }),
    [fix, permission, geometry, mapTrouble, retryMap, elevation, greens],
  );
  return <RoundGeoContext.Provider value={value}>{children}</RoundGeoContext.Provider>;
}
