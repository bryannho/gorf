import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing, typography } from '../../theme';
import { CLUB_LABELS, CLUB_LONG_LABELS } from '../../types/domain';
import type { ApproachClubBreakdown } from '../../types/stats';
import { Card } from '../Card';
import { DirectionalityStrip } from './DirectionalityStrip';
import {
  countLabel,
  formatFeet,
  formatShare,
  isEmpty,
  proximitySampleLabel,
  sampleLabel,
} from './format';

type ApproachClubCardProps = {
  breakdown: ApproachClubBreakdown;
};

/**
 * One club's approach record (§20 "Club Breakdown"): attempts, GIR %, GIR when
 * possible %, proximity, and the four-way miss tendency.
 *
 * Every figure carries its own denominator, because they differ: GIR is out of every
 * approach with the club, GIR when possible only out of the ones that had a chance,
 * and proximity only out of the ones where a distance was actually entered.
 */
export function ApproachClubCard({ breakdown }: ApproachClubCardProps) {
  const { club } = breakdown;

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <View style={styles.identity}>
          <Text style={styles.badge}>{CLUB_LABELS[club]}</Text>
          <Text style={styles.name} numberOfLines={1}>
            {CLUB_LONG_LABELS[club]}
          </Text>
        </View>
        <Text style={styles.attempts}>{countLabel(breakdown.attempts, 'approach', 'approaches')}</Text>
      </View>

      <View style={styles.statRow}>
        <MiniStat
          label="GIR"
          value={formatShare(breakdown.girPct)}
          sample={sampleLabel(breakdown.girPct)}
          empty={isEmpty(breakdown.girPct)}
        />
        <MiniStat
          label="When possible"
          value={formatShare(breakdown.girWhenPossiblePct)}
          sample={sampleLabel(breakdown.girWhenPossiblePct)}
          empty={isEmpty(breakdown.girWhenPossiblePct)}
          highlight
        />
        <MiniStat
          label="Proximity"
          value={formatFeet(breakdown.avgProximity)}
          sample={proximitySampleLabel(breakdown.avgProximity)}
          empty={isEmpty(breakdown.avgProximity)}
        />
      </View>

      <DirectionalityStrip
        directionality={breakdown}
        accessibilityPrefix={`${CLUB_LONG_LABELS[club]} miss tendency`}
      />

      <Text style={styles.errors}>
        {`Decision ${formatShare(breakdown.decisionErrorPct)} · Execution ${formatShare(
          breakdown.executionErrorPct,
        )}`}
      </Text>
    </Card>
  );
}

function MiniStat({
  label,
  value,
  sample,
  empty,
  highlight = false,
}: {
  label: string;
  value: string;
  sample: string;
  empty: boolean;
  highlight?: boolean;
}) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label}: ${value}, ${sample}`}>
      <Text style={styles.statLabel} numberOfLines={2}>
        {label}
      </Text>
      <Text style={[styles.statValue, highlight && styles.statValueHighlight, empty && styles.statValueEmpty]}>
        {value}
      </Text>
      <Text style={styles.statSample} numberOfLines={2}>
        {sample}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 },
  badge: { ...typography.subheading, color: colors.primary },
  name: { ...typography.body, color: colors.textSecondary, flexShrink: 1 },
  attempts: { ...typography.caption, color: colors.textMuted },
  statRow: { flexDirection: 'row', gap: spacing.md },
  stat: { flex: 1, flexBasis: 0, gap: spacing.xxs },
  statLabel: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  statValue: { ...typography.heading, color: colors.text },
  statValueHighlight: { color: colors.primary },
  statValueEmpty: { color: colors.textMuted },
  statSample: { ...typography.caption, color: colors.textMuted },
  errors: { ...typography.caption, color: colors.textSecondary },
});
