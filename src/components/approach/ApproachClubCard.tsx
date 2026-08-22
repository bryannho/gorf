import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing, typography } from '../../theme';
import { CLUB_LONG_LABELS } from '../../types/domain';
import type { ApproachClubBreakdown } from '../../types/stats';
import { DirectionalityStrip } from './DirectionalityStrip';
import { formatFeet, formatShare, isEmpty, proximitySampleLabel } from './format';

type ApproachClubCardProps = {
  breakdown: ApproachClubBreakdown;
};

/**
 * One club's approach detail (§20 "Club Breakdown"), revealed when its row in
 * `<ClubRows>` is opened.
 *
 * The row above already carries the club, its GIR % and its attempt count, so this
 * only adds what the row has no space for: the two other rates, proximity, the
 * four-way miss tendency, and the error split.
 *
 * Every figure carries its own denominator, because they differ: GIR is out of every
 * approach with the club, GIR when possible only out of the ones that had a chance,
 * and proximity only out of the ones where a distance was actually entered.
 */
export function ApproachClubCard({ breakdown }: ApproachClubCardProps) {
  const proximitySample = proximitySampleLabel(breakdown.avgProximity);

  return (
    <View style={styles.wrap}>
      <View style={styles.statRow}>
        <Figure
          label="When possible"
          value={formatShare(breakdown.girWhenPossiblePct)}
          empty={isEmpty(breakdown.girWhenPossiblePct)}
          highlight
        />
        <Figure
          label="Proximity"
          value={formatFeet(breakdown.avgProximity)}
          sample={proximitySample}
          empty={isEmpty(breakdown.avgProximity)}
        />
        <Figure
          label="Decision err"
          value={formatShare(breakdown.decisionErrorPct)}
          empty={isEmpty(breakdown.decisionErrorPct)}
        />
        <Figure
          label="Exec err"
          value={formatShare(breakdown.executionErrorPct)}
          empty={isEmpty(breakdown.executionErrorPct)}
        />
      </View>

      <DirectionalityStrip
        directionality={breakdown}
        accessibilityPrefix={`${CLUB_LONG_LABELS[breakdown.club]} miss tendency`}
      />
      {/* The four overlap by design — a short-left approach is both short and left —
          so they do not sum to 100% and the strip says so once, here. */}
      <Text style={styles.note}>These overlap: a short-left approach counts as both.</Text>
    </View>
  );
}

function Figure({
  label,
  value,
  sample = null,
  empty,
  highlight = false,
}: {
  label: string;
  value: string;
  sample?: string | null;
  empty: boolean;
  highlight?: boolean;
}) {
  return (
    <View
      style={styles.stat}
      accessible
      accessibilityLabel={sample ? `${label}: ${value}, ${sample}` : `${label}: ${value}`}
    >
      <Text style={styles.statLabel} numberOfLines={2}>
        {label}
      </Text>
      <Text
        style={[
          styles.statValue,
          highlight && styles.statValueHighlight,
          empty && styles.statValueEmpty,
        ]}
      >
        {value}
      </Text>
      {sample ? (
        <Text style={styles.statSample} numberOfLines={2}>
          {sample}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  statRow: { flexDirection: 'row', gap: spacing.sm },
  stat: { flex: 1, flexBasis: 0, gap: spacing.xxs },
  statLabel: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  statValue: { ...typography.figure, color: colors.text },
  statValueHighlight: { color: colors.good },
  statValueEmpty: { color: colors.borderStrong },
  statSample: { ...typography.count, color: colors.textMuted },
  note: { ...typography.count, color: colors.textMuted },
});
