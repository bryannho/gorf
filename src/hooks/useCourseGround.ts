import { useEffect, useRef, useState } from 'react';

import type { CourseGeometry } from '../geo/courseGeometry';
import { useAuth } from './useAuth';
import { useNetwork } from './useNetwork';

/** Where one kind of ground data comes from, and when a copy of it is enough. */
export type GroundSource<T> = {
  label: string;
  load: (courseId: string) => Promise<T | null>;
  save: (data: T) => Promise<void>;
  /** Null when there is none for this course. */
  fetch: (courseId: string) => Promise<T | null>;
  /** Whether a stored copy answers for everything mapped, so it needn't be fetched. */
  covers: (data: T, geometry: CourseGeometry) => boolean;
};

/**
 * The ground under a course (A5, A6): read from the phone, and fetched once a round when it
 * isn't there or misses something. Only after the course map, because the server works out
 * what to ask for from the mapped holes. Failing costs the extra it feeds and nothing else.
 *
 * `source` has to be a constant: this doesn't watch it for changes.
 */
export function useCourseGround<T extends { courseId: string }>(
  source: GroundSource<T>,
  { courseId, geometry, enabled }: { courseId: string | null; geometry: CourseGeometry | null; enabled: boolean },
): T | null {
  const { session } = useAuth();
  const { isOnline } = useNetwork();
  const [data, setData] = useState<T | null>(null);
  const asked = useRef<string | null>(null);
  const currentCourse = useRef(courseId);
  currentCourse.current = courseId;
  const from = useRef(source).current;

  useEffect(() => {
    if (!courseId) {
      setData(null);
      asked.current = null;
      return;
    }
    if (!enabled || geometry?.courseId !== courseId) return;
    let cancelled = false;
    void (async () => {
      const stored = await from.load(courseId);
      if (cancelled) return;
      if (stored) setData(stored);
      if (stored && from.covers(stored, geometry)) return;
      // No course map yet, so no greens to ask about. When it arrives this runs again.
      if (geometry.status === 'ERROR') return;
      if (!isOnline || !session || asked.current === courseId) return;
      asked.current = courseId;
      try {
        const fresh = await from.fetch(courseId);
        if (!fresh) return;
        await from.save(fresh);
        // Not `cancelled`: a newer course map re-runs this effect mid-download, and the
        // re-run leaves the asking to this one.
        if (currentCourse.current === courseId) setData(fresh);
      } catch (e) {
        asked.current = null;
        if (__DEV__) console.warn(`[${from.label}] fetch failed`, e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [courseId, enabled, from, geometry, isOnline, session]);

  return enabled && data?.courseId === courseId ? data : null;
}
