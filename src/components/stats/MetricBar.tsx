import { BarRow } from '../BarRow';
import type { Metric } from '../../types/stats';
import { barFraction, compactShareText, metricText, shareText } from './statsDisplay';

type MetricBarProps = {
  label: string;
  metric: Metric | null | undefined;
  /** Singular unit for the sample line: "drive", "hole", "putt". */
  noun?: string;
  pluralNoun?: string;
  color?: string;
  labelColor?: string;
  /**
   * `share` prints the count behind a distribution row, which is the point of one —
   * compressed to `12/42` for the 40pt slot at the end of the bar. `rate` prints no
   * count at all.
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
  noun = 'shot',
  pluralNoun,
  color,
  labelColor,
  sample = 'rate',
}: MetricBarProps) {
  const share = sample === 'share';
  return (
    <BarRow
      label={label}
      fraction={barFraction(metric)}
      valueLabel={metricText(metric)}
      countLabel={share ? compactShareText(metric) : null}
      // The bar shows `12/42`; a screen reader hears "12 of 42 drives". `noun` is
      // still doing its old job — it just no longer has a line of its own on screen.
      countSpoken={share ? shareText(metric, noun, pluralNoun) : null}
      color={color}
      labelColor={labelColor}
    />
  );
}
