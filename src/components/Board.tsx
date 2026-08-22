import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { colors, radii, spacing, typography } from '../theme';

type BoardProps = {
  children: ReactNode;
  style?: ViewStyle;
};

/**
 * The board (ui-primer §5.4) — the manual leaderboard, one inked panel per screen.
 *
 * It carries the single most important number on the screen at `hero` size, one or
 * two supporting figures, and on Overview and Scoring the trend chart.
 *
 * **One per screen, maximum.** Everything inside uses `onInk` / `onInk2`, and any
 * ramp colour inside uses the `*OnInk` variants — the base ramp is too dark to read
 * against the ink and simply disappears.
 */
export function Board({ children, style }: BoardProps) {
  return <View style={[styles.board, style]}>{children}</View>;
}

type BoardHeroProps = {
  label: string;
  /** The headline figure, already formatted. */
  value: string;
  /** Unit suffix at roughly 0.42em — `%`. */
  suffix?: string | null;
  /** One or two supporting figures beside the hero. */
  children?: ReactNode;
};

/** The hero row: a `hero`-sized figure, with supporting `<BoardStat>`s beside it. */
export function BoardHero({ label, value, suffix = null, children }: BoardHeroProps) {
  return (
    <View style={styles.hero}>
      <View style={styles.heroMain}>
        <Text style={styles.heroLabel}>{label}</Text>
        <Text style={styles.heroValue} numberOfLines={1} adjustsFontSizeToFit>
          {value}
          {suffix ? <Text style={styles.heroSuffix}>{suffix}</Text> : null}
        </Text>
      </View>
      {children}
    </View>
  );
}

type BoardStatProps = {
  label: string;
  value: string;
  /** A change line under the figure — already coloured by the caller. */
  note?: string | null;
  noteTone?: 'good' | 'bad' | 'muted';
};

/** A supporting figure beside the hero — smaller, still in the display face. */
export function BoardStat({ label, value, note = null, noteTone = 'muted' }: BoardStatProps) {
  return (
    <View style={styles.sub}>
      <Text style={styles.subLabel}>{label}</Text>
      <Text style={styles.subValue}>{value}</Text>
      {note ? <Text style={[styles.subNote, NOTE_TONE[noteTone]]}>{note}</Text> : null}
    </View>
  );
}

/** A caption under a chart on the board — "Strokes over par · oldest left". */
export function BoardCaption({ children }: { children: ReactNode }) {
  return <Text style={styles.caption}>{children}</Text>;
}

const styles = StyleSheet.create({
  board: {
    backgroundColor: colors.surfaceInverse,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    overflow: 'hidden',
  },
  hero: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.lg },
  heroMain: { flexShrink: 1 },
  heroLabel: {
    ...typography.label,
    color: colors.textInverseMuted,
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  heroValue: { ...typography.hero, color: colors.textInverse },
  heroSuffix: { fontSize: 30 },
  sub: { gap: spacing.xxs, paddingBottom: spacing.xs },
  subLabel: { ...typography.label, color: colors.textInverseMuted, textTransform: 'uppercase' },
  subValue: { ...typography.statValue, color: colors.textInverse },
  subNote: { ...typography.count },
  subNoteGood: { color: colors.goodOnInk },
  subNoteBad: { color: colors.disasterOnInk },
  subNoteMuted: { color: colors.textInverseMuted },
  caption: { ...typography.count, color: colors.textInverseMuted, marginTop: spacing.xs },
});

const NOTE_TONE = {
  good: styles.subNoteGood,
  bad: styles.subNoteBad,
  muted: styles.subNoteMuted,
} as const;
