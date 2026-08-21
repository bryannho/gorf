import { BarRow } from '../BarRow';
import type { Metric } from '../../types/stats';
import { barFraction, metricText, shareText } from './statsDisplay';

type MetricBarProps = {
  label: string;
  metric: Metric | null | undefined;
  /** Singular unit for the sample line: "drive", "hole", "putt". */
  noun: string;
  pluralNoun?: string;
  color?: string;
  /**
   * `share` reads "12 of 42 drives" — the count behind a distribution row, which is
   * the point of one. `rate` prints no sample line at all.
   */
  sample?: 'rate' | 'share';
};

/**
 * `<BarRow>` bound to a `Metric`, so no screen ever formats a percentage by hand and
 * accidentally turns "no data" into "0%" (spec §13).
 */
export function MetricBar({
  label,
  metric,
  noun,
  pluralNoun,
  color,
  sample = 'rate',
}: MetricBarProps) {
  return (
    <BarRow
      label={label}
      fraction={barFraction(metric)}
      valueLabel={metricText(metric)}
      sampleLabel={sample === 'share' ? shareText(metric, noun, pluralNoun) : undefined}
      color={color}
    />
  );
}
