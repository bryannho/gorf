import AsyncStorage from '@react-native-async-storage/async-storage';

import type { ElevationGrid } from '../geo/elevation';
import type { CourseGreens } from '../geo/greenSurface';

/**
 * A course's ground heights, on the phone. Kept apart from the course map because the two
 * arrive separately, and because the ground doesn't change: once a course's grid is here
 * it is only fetched again if a hole turns up outside it. The fine ground under the greens
 * is kept the same way, under its own key.
 */

const KEY_PREFIX = 'gorf.courseElevation.v1.';
const GREENS_KEY_PREFIX = 'gorf.courseGreens.v1.';

export async function loadElevation(courseId: string): Promise<ElevationGrid | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY_PREFIX + courseId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ElevationGrid;
    return parsed && parsed.courseId === courseId && Array.isArray(parsed.heights) ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveElevation(grid: ElevationGrid): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY_PREFIX + grid.courseId, JSON.stringify(grid));
  } catch (e) {
    // The in-memory copy still serves this session.
    console.warn('elevation write failed', e);
  }
}

export async function loadCourseGreens(courseId: string): Promise<CourseGreens | null> {
  try {
    const raw = await AsyncStorage.getItem(GREENS_KEY_PREFIX + courseId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CourseGreens;
    return parsed && parsed.courseId === courseId && Array.isArray(parsed.greens) ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveCourseGreens(greens: CourseGreens): Promise<void> {
  try {
    await AsyncStorage.setItem(GREENS_KEY_PREFIX + greens.courseId, JSON.stringify(greens));
  } catch (e) {
    console.warn('green elevation write failed', e);
  }
}
