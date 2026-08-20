import * as Haptics from 'expo-haptics';

/**
 * Every committing tap in the tracker buzzes. Shot entry happens eyes-up, mid-round,
 * one-handed — the haptic is how the golfer knows the tap landed without looking (§5).
 * Fire-and-forget: a failed haptic must never interrupt entry.
 */
export function tapFeedback(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

/** Slightly heavier — used when a tap ends something (hole advance, round finish). */
export function commitFeedback(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
}

/** Destructive taps: undo, delete. */
export function warnFeedback(): void {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
}
