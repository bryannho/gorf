import { createContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { fetchCourseGeometry, fetchElevation, GreenMarkRejected, submitGreenMark } from '../api/geometry';
import { holeGeometry, type CourseGeometry, type GreenCentre } from '../geo/courseGeometry';
import { coversCourse, type ElevationGrid } from '../geo/elevation';
import { greenYardages, type Fix } from '../geo/yardage';
import { useActiveRound } from '../hooks/useActiveRound';
import { useAuth } from '../hooks/useAuth';
import { useNetwork } from '../hooks/useNetwork';
import { usePlaysLikeSetting } from '../hooks/usePlaysLikeSetting';
import { setRoundActivityMiddle } from '../live-activity';
import { loadElevation, saveElevation } from '../location/elevationStore';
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
  /** The ground under it, for "plays like". Null when unknown, and when that's turned off. */
  elevation: ElevationGrid | null;
};

export const RoundGeoContext = createContext<RoundGeoValue | null>(null);

/**
 * Location and course geometry for the round in progress (gps-and-social-spec.md A2).
 *
 * The watcher's life is the round's life: it starts when a round exists and stops
 * the moment it does not — finished, discarded, or never begun. A golfer browsing
 * their stats mid-round ("keep for later") is still on the course, so it keeps
 * running then, exactly as the Lock Screen banner does.
 *
 * Everything this adds to the tracker is read-only: yardages and a green to measure
 * to. None of it adds a tap to logging a shot (§5).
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
  // a newly mapped green or a fresh crowd mark reaches the phone.
  const fetchedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!courseId) {
      setGeometry(null);
      fetchedFor.current = null;
      return;
    }
    let cancelled = false;
    // A new round at another course must not measure to the last course's greens.
    setGeometry((g) => (g?.courseId === courseId ? g : null));
    void loadCourseGeometry(courseId).then((stored) => {
      // The server's answer may already be here; it is newer than the stored copy.
      if (!cancelled && stored) setGeometry((g) => (g?.courseId === courseId ? g : stored));
    });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  useEffect(() => {
    if (!courseId || !isOnline || !session || fetchedFor.current === courseId) return;
    fetchedFor.current = courseId;
    let cancelled = false;
    fetchCourseGeometry(courseId)
      .then((fresh) => {
        if (cancelled) return;
        setGeometry(fresh);
        void saveCourseGeometry(fresh);
      })
      .catch((e) => {
        // Try again on the next reconnect; until then, the stored copy (if any) serves.
        fetchedFor.current = null;
        if (__DEV__) console.warn('[geometry] fetch failed', e);
      });
    return () => {
      cancelled = true;
    };
  }, [courseId, isOnline, session]);

  // --- the ground ----------------------------------------------------------------
  // For "plays like" (A5). Wanted only when that's on, and only after the course map: the
  // server draws the grid around the mapped holes. Read from the phone, and fetched when
  // it isn't there or misses a hole. Failing costs the extra figure and nothing else.
  const [playsLikeOn] = usePlaysLikeSetting();
  const [elevation, setElevation] = useState<ElevationGrid | null>(null);
  const elevationAsked = useRef<string | null>(null);
  const currentCourse = useRef(courseId);
  currentCourse.current = courseId;
  const mapReady = geometry !== null && geometry.courseId === courseId;
  useEffect(() => {
    if (!courseId) {
      setElevation(null);
      elevationAsked.current = null;
      return;
    }
    if (!playsLikeOn || !mapReady || !geometry) return;
    let cancelled = false;
    void (async () => {
      const stored = await loadElevation(courseId);
      if (cancelled) return;
      if (stored) setElevation(stored);
      if (stored && coversCourse(stored, geometry)) return;
      if (!isOnline || !session || elevationAsked.current === courseId) return;
      elevationAsked.current = courseId;
      try {
        const fresh = await fetchElevation(courseId);
        if (!fresh) return;
        await saveElevation(fresh);
        // Not `cancelled`: a newer course map re-runs this effect mid-download, and the
        // re-run leaves the asking to this one.
        if (currentCourse.current === courseId) setElevation(fresh);
      } catch (e) {
        elevationAsked.current = null;
        if (__DEV__) console.warn('[elevation] fetch failed', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [courseId, geometry, isOnline, mapReady, playsLikeOn, session]);
  const shownElevation = playsLikeOn && elevation?.courseId === courseId ? elevation : null;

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
    () => ({ fix, permission, geometry, elevation: shownElevation }),
    [fix, permission, geometry, shownElevation],
  );
  return <RoundGeoContext.Provider value={value}>{children}</RoundGeoContext.Provider>;
}
