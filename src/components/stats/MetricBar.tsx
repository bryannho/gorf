import { BarRow } from '../BarRow';
import type { Metric } from '../../types/stats';
import { barFraction, metricText, sampleText, shareText } from './statsDisplay';

type MetricBarProps = {
  label: string;
  metric: Metric | null | undefined;
  /** Singular unit for the sample line: "drive", "hole", "putt". */
  noun: string;
  pluralNoun?: string;
  color?: string;
  /**
   * `rate` (default) reads "n = 38 of 42 drives"; `share` reads "12 of 42 drives",
   * which is what a distribution row actually wants to say.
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
      sampleLabel={
        sample === 'share'
          ? shareText(metric, noun, pluralNoun)
          : sampleText(metric, noun, pluralNoun)
      }
      color={color}
    />
  );
}
