import { StyleSheet, Text, View } from 'react-native';

import { colors, radii, sizes, spacing, typography } from '../theme';

/**
 * `xs` and `sm` draw the glyph alone — the score is illegible inside a 9pt shape, and
 * at strip scale the shape is the whole message. `md` and `lg` print the score inside.
 */
export type ScoreMarkerSize = 'xs' | 'sm' | 'card' | 'md' | 'lg';

type ScoreMarkerProps = {
  score: number | null;
  par: number;
  size?: ScoreMarkerSize;
  /**
   * Board markers switch to the `*OnInk` ramp. The base ramp is tuned for paper and
   * disappears into the ink (ui-primer §5.4).
   */
  onInk?: boolean;
};

/**
 * A hole score drawn in scorecard notation (§22).
 *
 *   eagle or better  ◎  double circle
 *   birdie           ○  circle
 *   par                 no marker
 *   bogey            □  square
 *   double           ⧈  double square
 *   triple or worse  ■  solid square
 *
 * This is the convention every golfer already reads on a paper card, so the shape
 * carries the to-par relationship faster than the `+1` beside it does. Colour
 * reinforces it but never carries it alone — the shapes stay legible in greyscale
 * and to anyone who can't distinguish the red from the green. Triple and worse share the
 * solid square: the score inside it, under the hole's par, says which.
 *
 * Par deliberately gets nothing: marking every hole would make the outliers stop
 * standing out, which is the entire job of the notation.
 */
export function ScoreMarker({ score, par, size = 'md', onInk = false }: ScoreMarkerProps) {
  const metrics = METRICS[size];

  // At strip scale the shape carries everything and the score would be illegible
  // inside a 9pt glyph, so `xs` draws the marker alone (ui-primer §6).
  if (size === 'xs' || size === 'sm') {
    return <StripMarker score={score} par={par} onInk={onInk} glyph={metrics.outer} />;
  }

  if (score === null) {
    return (
      <View style={[styles.slot, { width: metrics.outer, height: metrics.outer }]}>
        <Text style={[styles.value, metrics.text, styles.empty]}>—</Text>
      </View>
    );
  }

  const toPar = score - par;
  const shape = shapeFor(toPar);
  const tint = tintFor(toPar, onInk);

  const solid = shape === 'solid-square';

  const label = (
    <Text
      style={[styles.value, metrics.text, { color: solid ? (onInk ? colors.text : colors.textInverse) : tint }]}
      allowFontScaling={false}
    >
      {score}
    </Text>
  );

  if (shape === 'none') {
    return (
      <View style={[styles.slot, { width: metrics.outer, height: metrics.outer }]}>{label}</View>
    );
  }

  if (solid) {
    const box = {
      width: metrics.outer,
      height: metrics.outer,
      borderRadius: metrics.squareRadius + 2,
      backgroundColor: tint,
    };
    return <View style={[styles.slot, box]}>{label}</View>;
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

/**
 * The strip glyph: shape only, no number.
 *
 * Par gets a small dot rather than nothing. In a full-size card an unmarked hole
 * reads as par because the score is printed inside it; in a strip of nine or eighteen
 * markers an empty slot reads as a *missing hole*, which is a different claim.
 */
function StripMarker({
  score,
  par,
  onInk,
  glyph,
}: {
  score: number | null;
  par: number;
  onInk: boolean;
  glyph: number;
}) {
  const box = { width: glyph, height: glyph };
  const dot = { width: glyph * 0.42, height: glyph * 0.42 };

  if (score === null) {
    return <View style={[styles.strip, box]} accessibilityElementsHidden />;
  }

  const toPar = score - par;
  const tint = tintFor(toPar, onInk);
  const shape = shapeFor(toPar);

  if (shape === 'none') {
    return (
      <View style={[styles.strip, box]}>
        <View style={[styles.stripPar, dot, onInk && styles.stripParOnInk]} />
      </View>
    );
  }

  const rounded = shape === 'circle' || shape === 'double-circle';
  // Two channels, as ever: the shape says which side of par, what is in it says how far.
  // A double's second square would close up at this size, so it is a mark in the middle,
  // and only triple or worse fills.
  const filled = shape === 'double-circle' || shape === 'solid-square';

  return (
    <View
      style={[
        styles.strip,
        box,
        styles.stripShape,
        {
          borderColor: tint,
          borderRadius: rounded ? radii.pill : 0,
          borderWidth: glyph > 12 ? 2 : 1.6,
        },
        filled && { backgroundColor: tint },
      ]}
    >
      {shape === 'double-square' ? <View style={[dot, { backgroundColor: tint }]} /> : null}
    </View>
  );
}

type Shape = 'double-circle' | 'circle' | 'none' | 'square' | 'double-square' | 'solid-square';

function shapeFor(toPar: number): Shape {
  if (toPar <= -2) return 'double-circle';
  if (toPar === -1) return 'circle';
  if (toPar === 0) return 'none';
  if (toPar === 1) return 'square';
  if (toPar === 2) return 'double-square';
  return 'solid-square';
}

/** Same semantic tokens the stats tabs use, so a birdie is one colour app-wide. */
function tintFor(toPar: number, onInk = false): string {
  if (toPar < 0) return onInk ? colors.goodOnInk : colors.good;
  if (toPar === 0) return onInk ? colors.textInverse : colors.text;
  if (toPar === 1) return onInk ? colors.badOnInk : colors.bad;
  return onInk ? colors.disasterOnInk : colors.disaster;
}

const SM = {
  outer: 17,
  inner: 17,
  squareRadius: 0,
  text: { ...typography.count },
} as const;

const XS = {
  outer: sizes.markerXs,
  inner: sizes.markerXs,
  squareRadius: 0,
  text: { ...typography.count },
} as const;

/** Sized to fit nine across a board's inner width, score still legible inside. */
const CARD = {
  outer: 30,
  inner: 24,
  squareRadius: 2,
  text: { ...typography.figure, fontSize: 14, lineHeight: 17 },
} as const;

const MD = {
  outer: 36,
  inner: 28,
  squareRadius: 3,
  text: { ...typography.figure },
} as const;

const LG = {
  outer: 48,
  inner: 38,
  squareRadius: 4,
  text: { ...typography.figureLg },
} as const;

const METRICS = { xs: XS, sm: SM, card: CARD, md: MD, lg: LG } as const;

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

  strip: { alignItems: 'center', justifyContent: 'center' },
  stripShape: { borderWidth: 1.6 },
  stripPar: { borderRadius: radii.pill, backgroundColor: colors.borderStrong },
  stripParOnInk: { backgroundColor: colors.textInverseMuted },
});
