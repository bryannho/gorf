import * as Location from 'expo-location';

import type { Fix } from '../geo/yardage';

/**
 * The one place the app talks to `expo-location` (gps-and-social-spec.md A2).
 *
 * Kept this thin on purpose: everything that decides what a fix *means* — yardages,
 * whether a shot gets a position — is pure code in `src/geo/` and testable without a
 * device. This file only starts, stops and translates.
 */

export type LocationPermission = 'undetermined' | 'granted' | 'denied';

/**
 * Metres the golfer must move before the next fix. Three is about the resolution of
 * a phone's GPS under open sky, so anything finer is noise and costs battery over a
 * 4½-hour round (A2).
 */
const DISTANCE_INTERVAL_M = 3;

function toPermission(status: Location.PermissionStatus): LocationPermission {
  if (status === Location.PermissionStatus.GRANTED) return 'granted';
  if (status === Location.PermissionStatus.DENIED) return 'denied';
  return 'undetermined';
}

/**
 * When In Use, never Always (A2). Asks only if iOS has not been asked yet — a golfer
 * who said no is not asked again on every round; Settings is where they change it.
 */
export async function ensureLocationPermission(): Promise<LocationPermission> {
  try {
    const current = await Location.getForegroundPermissionsAsync();
    if (current.status !== Location.PermissionStatus.UNDETERMINED || !current.canAskAgain) {
      return toPermission(current.status);
    }
    const asked = await Location.requestForegroundPermissionsAsync();
    return toPermission(asked.status);
  } catch {
    // No native module (an old dev build) behaves like a refusal: yardages read `—`.
    return 'denied';
  }
}

function toFix(location: Location.LocationObject): Fix | null {
  const { latitude, longitude, accuracy } = location.coords;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return {
    lat: latitude,
    lng: longitude,
    // iOS reports no accuracy only for a fix it does not trust; treat it as useless.
    accuracyM: typeof accuracy === 'number' && accuracy >= 0 ? accuracy : Number.POSITIVE_INFINITY,
    timestamp: location.timestamp,
  };
}

export type StopWatching = () => void;

/**
 * Streams fixes until the returned function is called. Highest accuracy: this is a
 * rangefinder, and the round is when it is worth the battery. The watcher is only
 * ever running while a round is (A2).
 */
export async function watchFixes(onFix: (fix: Fix) => void): Promise<StopWatching> {
  const subscription = await Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.Highest,
      distanceInterval: DISTANCE_INTERVAL_M,
    },
    (location) => {
      const fix = toFix(location);
      if (fix) onFix(fix);
    },
  );
  return () => subscription.remove();
}
