import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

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
 * Fixes arrive through a task-manager task, not `watchPositionAsync`: only the task
 * path sets `allowsBackgroundLocationUpdates`, and without it the Lock Screen
 * yardage freezes the moment the phone locks (A2). Started from the foreground
 * under When In Use, iOS keeps it running in the background behind the blue pill —
 * no Always permission involved.
 */
const LOCATION_TASK = 'gorf-round-location';

let listener: ((fix: Fix) => void) | null = null;

/**
 * Must run at module load, before the app registers: iOS can relaunch the app in the
 * background to deliver a fix, and the task has to exist by then. `index.ts` imports
 * this file first for that reason.
 */
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data || !listener) return;
  // Batched deliveries come oldest first; only the newest is a yardage.
  const latest = data.locations[data.locations.length - 1];
  const fix = latest ? toFix(latest) : null;
  if (fix) listener(fix);
});

/**
 * Streams fixes until the returned function is called. Highest accuracy: this is a
 * rangefinder, and the round is when it is worth the battery. The watcher is only
 * ever running while a round is (A2).
 */
export async function watchFixes(onFix: (fix: Fix) => void): Promise<StopWatching> {
  listener = onFix;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.Highest,
    distanceInterval: DISTANCE_INTERVAL_M,
    activityType: Location.ActivityType.Fitness,
    // A golfer stands still over every putt; iOS would read that as "done" and pause.
    pausesUpdatesAutomatically: false,
    // The pill tells the golfer location is still on — and App Review expects it.
    showsBackgroundLocationIndicator: true,
  });
  // Updates only fire after moving `DISTANCE_INTERVAL_M`, and a relaunch while the
  // task is still registered delivers nothing until then: a golfer reopening the app
  // on the tee would read "finding GPS" until they walked off it. Ask once now.
  void Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest })
    .then((location) => {
      const fix = toFix(location);
      if (fix && listener === onFix) onFix(fix);
    })
    .catch(() => undefined);
  return () => {
    if (listener === onFix) listener = null;
    void Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)
      .then((started) => (started ? Location.stopLocationUpdatesAsync(LOCATION_TASK) : undefined))
      .catch(() => undefined);
  };
}
