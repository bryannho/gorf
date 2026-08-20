import { StyleSheet, Text, View } from 'react-native';

import { colors, radii, spacing, typography } from '../theme';

export type ScoreMarkerSize = 'md' | 'lg';

type ScoreMarkerProps = {
  score: number | null;
  par: number;
  size?: ScoreMarkerSize;
};

/**
 * A hole score drawn in scorecard notation (§22).
 *
 *   eagle or better  ◎  double circle
 *   birdie           ○  circle
 *   par                 no marker
 *   bogey            □  square
 *   double or worse  ⧈  double square
 *
 * This is the convention every golfer already reads on a paper card, so the shape
 * carries the to-par relationship faster than the `+1` beside it does. Colour
 * reinforces it but never carries it alone — the shapes stay legible in greyscale
 * and to anyone who can't distinguish the red from the green.
 *
 * Par deliberately gets nothing: marking every hole would make the outliers stop
 * standing out, which is the entire job of the notation.
 */
export function ScoreMarker({ score, par, size = 'md' }: ScoreMarkerProps) {
  const metrics = size === 'lg' ? LG : MD;

  if (score === null) {
    return (
      <View style={[styles.slot, { width: metrics.outer, height: metrics.outer }]}>
        <Text style={[styles.value, metrics.text, styles.empty]}>—</Text>
      </View>
    );
  }

  const toPar = score - par;
  const shape = shapeFor(toPar);
  const tint = tintFor(toPar);

  const label = (
    <Text style={[styles.value, metrics.text, { color: tint }]} allowFontScaling={false}>
      {score}
    </Text>
  );

  if (shape === 'none') {
    return (
      <View style={[styles.slot, { width: metrics.outer, height: metrics.outer }]}>{label}</View>
    );
  }

  const rounded = shape === 'circle' || shape === 'double-circle';
  const doubled = shape === 'double-circle' || shape === 'double-square';

  const inner = (
    <View
      style={[
        styles.ring,
        {
          width: metrics.inner,
          height: metrics.inner,
          borderColor: tint,
          borderRadius: rounded ? radii.pill : metrics.squareRadius,
        },
      ]}
    >
      {label}
    </View>
  );

  if (!doubled) {
    return <View style={[styles.slot, { width: metrics.outer, height: metrics.outer }]}>{inner}</View>;
  }

  return (
    <View style={[styles.slot, { width: metrics.outer, height: metrics.outer }]}>
      <View
        style={[
          styles.ring,
          {
            width: metrics.outer,
            height: metrics.outer,
            borderColor: tint,
            borderRadius: rounded ? radii.pill : metrics.squareRadius + 2,
          },
        ]}
      >
        {inner}
      </View>
    </View>
  );
}

type Shape = 'double-circle' | 'circle' | 'none' | 'square' | 'double-square';

function shapeFor(toPar: number): Shape {
  if (toPar <= -2) return 'double-circle';
  if (toPar === -1) return 'circle';
  if (toPar === 0) return 'none';
  if (toPar === 1) return 'square';
  return 'double-square';
}

/** Same semantic tokens the stats tabs use, so a birdie is one colour app-wide. */
function tintFor(toPar: number): string {
  if (toPar < 0) return colors.good;
  if (toPar === 0) return colors.text;
  if (toPar === 1) return colors.bad;
  return colors.disaster;
}

const MD = {
  outer: 40,
  inner: 32,
  squareRadius: 3,
  text: { ...typography.bodyStrong },
} as const;

const LG = {
  outer: 52,
  inner: 42,
  squareRadius: 4,
  text: { ...typography.heading },
} as const;

const styles = StyleSheet.create({
  slot: { alignItems: 'center', justifyContent: 'center' },
  ring: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    paddingHorizontal: spacing.xxs,
  },
  value: { color: colors.text },
  empty: { color: colors.textMuted },
});
