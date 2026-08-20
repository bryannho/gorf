import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing, typography } from '../../theme';
import { Stepper } from './Stepper';

type QuickScorePanelProps = {
  par: number;
  score: number | null;
  putts: number | null;
  onChange: (score: number | null, putts: number | null) => void;
};

/**
 * Quick-score mode (§1 decisions): score and putts only, no shots. For the hole you
 * played while your phone was in your bag. Nothing here is a shot, so nothing here
 * feeds driving/approach/short-game stats — the hole is `QUICK` and the analytics
 * views exclude it from every shot-level denominator.
 */
export function QuickScorePanel({ par, score, putts, onChange }: QuickScorePanelProps) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.blurb}>
        Score and putts only — this hole won't appear in shot-level stats.
      </Text>

      <Stepper
        label="Score"
        value={score ?? par}
        min={1}
        max={15}
        onChange={(next) => onChange(next, putts)}
      />
      <Stepper
        label="Putts"
        value={putts ?? 0}
        min={0}
        max={10}
        onChange={(next) => onChange(score ?? par, next)}
      />

      {score === null ? (
        <Text style={styles.hint}>Tap + or − to record this hole — par {par} is only a starting point.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.lg },
  blurb: { ...typography.caption, color: colors.textMuted },
  hint: { ...typography.caption, color: colors.textMuted },
});
