import { colors } from '../theme';
import type { Shot } from '../types/domain';

/**
 * The ramp colour for one shot — the 3pt tick beside a row in the shot list and in
 * Round Detail (ui-primer §9, screen 07).
 *
 * This is the one place the analytics language reaches into entry: the tick beside a
 * drive is the same green the Driving tab paints "Good" with, so the vocabulary a
 * golfer learns on the tee is the one they read in the stats.
 *
 * A penalty overrides everything. Past that, each purpose is graded by the field that
 * actually says how the shot came out — and a shot whose grading field was never
 * recorded gets `null`, which draws a rule-grey tick rather than a fabricated verdict.
 */
export function shotToneColor(shot: Shot): string {
  if (shot.penaltyStrokes > 0) return colors.disaster;

  switch (shot.purpose) {
    case 'TEE': {
      switch (shot.driveQuality) {
        case 'GOOD':
          return colors.good;
        case 'NEUTRAL':
          return colors.neutral;
        case 'BAD':
          return colors.bad;
        case 'DISASTER':
          return colors.disaster;
      }
      return colors.border;
    }

    case 'ATTACK_GREEN': {
      // The matrix already says where it finished, so the tick grades it: on the
      // green is fairway, a one-axis miss is rough, a two-axis miss is a bunker.
      if (shot.approachResult === 'GIR') return colors.good;
      if (shot.executionError || shot.decisionError) return colors.bad;
      const twoAxis = shot.approachResult.includes('_');
      return twoAxis ? colors.bad : colors.neutral;
    }

    case 'SHORT_GAME': {
      if (shot.executionError || shot.decisionError) return colors.bad;
      // Inside ten feet from around the green is the shot doing its job.
      if (shot.proximityFeet !== null) {
        return shot.proximityFeet <= 10 ? colors.good : colors.neutral;
      }
      return colors.border;
    }

    case 'PUTT':
      return shot.made ? colors.good : colors.neutral;

    // Recovery shots exist to keep the shot count honest, not to be graded (plan §6.2).
    case 'RECOVERY':
      return colors.border;
  }

  return colors.border;
}

/**
 * The ramp colour for a running to-par figure — the tracker header, and the same
 * number on the Lock Screen.
 *
 * Level is fairway and a bad day is sand, so a glance at either reads the same
 * language as the stats tabs. `onInk` switches to the `*OnInk` variants, which is
 * not optional on a dark panel: the base ramp is tuned for paper and the middle two
 * steps disappear into the ink (ui-primer §5.4).
 */
export function toParTone(toPar: number | null, options: { onInk?: boolean } = {}): string {
  const onInk = options.onInk ?? false;
  if (toPar === null) return onInk ? colors.textInverseMuted : colors.textMuted;
  if (toPar <= 0) return onInk ? colors.goodOnInk : colors.good;
  if (toPar <= 4) return onInk ? colors.neutralOnInk : colors.neutralInk;
  if (toPar <= 10) return onInk ? colors.badOnInk : colors.badInk;
  return onInk ? colors.disasterOnInk : colors.disaster;
}
