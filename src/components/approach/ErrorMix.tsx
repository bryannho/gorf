import { StyleSheet, View } from 'react-native';

import { colors } from '../../theme';
import {
  ERROR_CLASSIFICATIONS,
  type ErrorClassification,
  type Metric,
} from '../../types/stats';
import { BarRow } from '../BarRow';
import { compactShareText } from '../stats/statsDisplay';
import { formatShare } from './format';

type ErrorMixProps = {
  breakdown: { classification: ErrorClassification; metric: Metric }[];
};

/**
 * Short forms of `ERROR_CLASSIFICATION_LABELS`. The bar's label column is a fixed
 * 74pt so the tracks line up, and "Decision error" truncates to "Decision…" there.
 * The section heading above already says these are errors, so the word is redundant
 * here — the shared labels keep it for the places that have room.
 */
const SHORT_LABELS: Record<ErrorClassification, string> = {
  NO_ERROR: 'No error',
  DECISION: 'Decision',
  EXECUTION: 'Execution',
  BOTH: 'Both',
};

/** One colour per classification, worst last — the §10 truth table read left to right. */
const TONES: Record<ErrorClassification, string> = {
  NO_ERROR: colors.good,
  DECISION: colors.neutral,
  EXECUTION: colors.bad,
  BOTH: colors.disaster,
};

/**
 * The §10 breakdown: No error / Decision / Execution / Both.
 *
 * Decision and execution are independent fields, so this four-way split is the only
 * place their combination is visible — the two headline rates each count a "Both"
 * shot once, and would otherwise hide it.
 */
export function ErrorMix({ breakdown }: ErrorMixProps) {
  const lookup = new Map(breakdown.map((row) => [row.classification, row.metric]));

  return (
    <View style={styles.wrap}>
      {ERROR_CLASSIFICATIONS.map((classification) => {
        const metric = lookup.get(classification);
        if (!metric) return null;
        return (
          <BarRow
            key={classification}
            label={SHORT_LABELS[classification]}
            fraction={metric.value}
            valueLabel={formatShare(metric)}
            countLabel={compactShareText(metric)}
            countSpoken={
              metric.denominator === 0
                ? 'not enough data'
                : `${metric.numerator} of ${metric.denominator} shots`
            }
            color={TONES[classification]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {},
});
