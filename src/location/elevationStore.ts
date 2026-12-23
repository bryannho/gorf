import AsyncStorage from '@react-native-async-storage/async-storage';

import type { ElevationGrid } from '../geo/elevation';

/**
 * A course's ground heights, on the phone. Kept apart from the course map because the two
 * arrive separately, and because the ground doesn't change: once a course's grid is here
 * it is only fetched again if a hole turns up outside it.
 */

const KEY_PREFIX = 'gorf.courseElevation.v1.';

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
