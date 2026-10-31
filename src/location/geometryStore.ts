import AsyncStorage from '@react-native-async-storage/async-storage';

import type { CourseGeometry } from '../geo/courseGeometry';

/**
 * The course map, on the phone.
 *
 * Geometry is fetched when a round starts, which is the last moment the app is
 * guaranteed signal (§5.3). After that it has to survive the round without the
 * network — including an app kill on the 14th tee — so it is kept beside the active
 * round, under its own key. A separate key, rather than a field on the round, so the
 * round's own schema version does not move for it.
 */

const KEY_PREFIX = 'gorf.courseGeometry.v1.';

export async function loadCourseGeometry(courseId: string): Promise<CourseGeometry | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY_PREFIX + courseId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CourseGeometry;
    return parsed && parsed.courseId === courseId && typeof parsed.holes === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveCourseGeometry(geometry: CourseGeometry): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY_PREFIX + geometry.courseId, JSON.stringify(geometry));
  } catch (e) {
    // The in-memory copy still serves this session; only a relaunch offline loses it.
    console.warn('course geometry write failed', e);
  }
}
