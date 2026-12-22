import { HStack, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  activityBackgroundTint,
  font,
  foregroundColor,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  padding,
} from '@expo/ui/swift-ui/modifiers';
import type { LiveActivityLayout } from 'expo-widgets';

/**
 * What the Lock Screen is told about the round.
 *
 * Everything here is already formatted, and that is not laziness — it is the shape
 * of the runtime. The layout below is **serialized to source and evaluated in a
 * separate JavaScriptCore context** that has the SwiftUI globals in it and nothing
 * else. It cannot import `scoring.ts`, so it cannot call `formatToPar`; it cannot
 * import `theme.ts`, so it cannot look up the ramp. Anything it would otherwise
 * calculate or look up has to arrive as a prop.
 *
 * So the app calculates and the widget paints (§26, one step further than usual).
 * The colours in particular are passed rather than inlined, which is what keeps
 * `theme.ts` the only place a colour is written down (CLAUDE.md "Styling").
 */
export type RoundActivityProps = {
  courseName: string;
  holeNumber: number;
  /** Null only if the round somehow has no hole under `currentHole` — "—", not 0. */
  par: number | null;
  /**
   * Yards to the middle of the current green, already a string: "142", or "—" with
   * no green on file, no fix, or location turned off. Never "0".
   */
  middle: string;
  /** Already through `formatToPar` — "+4", "E", or "—" before the first hole closes. */
  toPar: string;
  /** Already through `toParTone(…, { onInk: true })`. The banner is an ink board. */
  toParColor: string;
  holesScored: number;
  putts: number | null;
  /** The board fill, `colors.surfaceInverse`. */
  ink: string;
  /** `colors.textInverse` and `colors.textInverseMuted`. */
  onInk: string;
  onInkMuted: string;
};

/**
 * The round, on the Lock Screen and in the Dynamic Island.
 *
 *   ┌─────────────────────────────────────────┐
 *   │  RANCHO PARK GOLF CLUB    MID     +4    │
 *   │  HOLE 12 · PAR 4          142  THRU 11  │
 *   └─────────────────────────────────────────┘
 *
 * The middle yardage sits between the hole and the score: it is the number the
 * golfer pulls the phone out for between shots, so it gets a column of its own
 * rather than a place in the small print.
 *
 * Three faces do not survive the trip — Big Shoulders, IBM Plex Mono and Instrument
 * Sans are loaded at runtime by `expo-font` inside the app process, and this widget
 * is a different process with a different bundle. What *is* here is the system's own
 * monospaced design, so the half of the rule that says "the mono reports" still
 * holds: every label and count below is mono, and the figures carry
 * `monospacedDigit` so the number does not jitter as the round moves.
 *
 * The to-par figure is the headline in the ramp, exactly as the tracker header
 * carries it. Colour reinforces the number; it never replaces it.
 */
export function roundActivityLayout(props: RoundActivityProps): LiveActivityLayout {
  'widget';

  const label = font({ size: 11, weight: 'semibold', design: 'monospaced' });
  const hero = font({ size: 34, weight: 'bold' });

  const puttsSuffix =
    props.putts === null ? '' : ` · ${props.putts} PUTT${props.putts === 1 ? '' : 'S'}`;
  // Missing data reads as "—", never 0, on the Lock Screen too.
  const parText = props.par === null ? 'PAR —' : `PAR ${props.par}`;

  return {
    banner: (
      <HStack
        spacing={12}
        modifiers={[padding({ horizontal: 18, vertical: 14 }), activityBackgroundTint(props.ink)]}
      >
        <VStack alignment="leading" spacing={5}>
          <Text modifiers={[label, foregroundColor(props.onInkMuted), lineLimit(1)]}>
            {props.courseName.toUpperCase()}
          </Text>
          <Text
            modifiers={[
              font({ size: 15, weight: 'semibold', design: 'monospaced' }),
              foregroundColor(props.onInk),
              lineLimit(1),
            ]}
          >
            {`HOLE ${props.holeNumber} · ${parText}`}
          </Text>
        </VStack>

        <Spacer />

        <VStack alignment="trailing" spacing={2}>
          <Text modifiers={[label, foregroundColor(props.onInkMuted), lineLimit(1)]}>MID</Text>
          <Text
            modifiers={[
              font({ size: 22, weight: 'semibold', design: 'monospaced' }),
              monospacedDigit(),
              foregroundColor(props.onInk),
              lineLimit(1),
            ]}
          >
            {props.middle}
          </Text>
        </VStack>

        <VStack alignment="trailing" spacing={2}>
          <Text
            modifiers={[
              hero,
              monospacedDigit(),
              foregroundColor(props.toParColor),
              lineLimit(1),
              minimumScaleFactor(0.6),
            ]}
          >
            {props.toPar}
          </Text>
          <Text modifiers={[label, foregroundColor(props.onInkMuted), lineLimit(1)]}>
            {`THRU ${props.holesScored}`}
          </Text>
        </VStack>
      </HStack>
    ),

    // The Dynamic Island compact state is two glances wide: which hole, and how the
    // round is going. Nothing else fits, and nothing else is asked for as often.
    compactLeading: (
      <Text modifiers={[label, monospacedDigit(), foregroundColor(props.onInk)]}>
        {`${props.holeNumber}`}
      </Text>
    ),
    compactTrailing: (
      <Text
        modifiers={[
          font({ size: 15, weight: 'bold' }),
          monospacedDigit(),
          foregroundColor(props.toParColor),
        ]}
      >
        {props.toPar}
      </Text>
    ),
    minimal: (
      <Text
        modifiers={[
          font({ size: 13, weight: 'bold' }),
          monospacedDigit(),
          foregroundColor(props.toParColor),
        ]}
      >
        {props.toPar}
      </Text>
    ),

    expandedLeading: (
      <VStack alignment="leading" spacing={2}>
        <Text modifiers={[label, foregroundColor(props.onInkMuted)]}>HOLE</Text>
        <Text
          modifiers={[
            font({ size: 26, weight: 'bold' }),
            monospacedDigit(),
            foregroundColor(props.onInk),
          ]}
        >
          {`${props.holeNumber}`}
        </Text>
      </VStack>
    ),
    expandedTrailing: (
      <VStack alignment="trailing" spacing={2}>
        <Text modifiers={[label, foregroundColor(props.onInkMuted)]}>TO PAR</Text>
        <Text
          modifiers={[
            font({ size: 26, weight: 'bold' }),
            monospacedDigit(),
            foregroundColor(props.toParColor),
          ]}
        >
          {props.toPar}
        </Text>
      </VStack>
    ),
    expandedBottom: (
      <Text modifiers={[label, foregroundColor(props.onInkMuted), lineLimit(1)]}>
        {`${parText} · MID ${props.middle} · THRU ${props.holesScored}${puttsSuffix}`}
      </Text>
    ),
  };
}
