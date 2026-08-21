/**
 * Wiring for the §24 window comparison on the stats tabs.
 *
 * A comparison turns every `<StatTile>` into a reading of two windows rather than
 * one, and each tile needs three props to do it: the baseline metric, the label the
 * delta hangs off, and which direction counts as progress. Spelling those out on
 * forty tiles across four screens is how they drift apart, so a screen builds one
 * binder here and spreads it instead.
 *
 *   const vs = compareBinder(compareLabel, comparison);
 *   <StatTile label="Avg to par" metric={data.avgToPar} {...vs(c => c.avgToPar, 'lower')} />
 *
 * The baseline is read through a selector rather than passed directly so a screen
 * never has to litter itself with `?.` chains for data that may not have loaded —
 * and so a comparison that is switched off short-circuits before touching it.
 */

import type { BetterWhen, MetricLike } from '../StatTile';

export type TileComparison = {
  compare: MetricLike | null;
  compareLabel: string | null;
  betterWhen: BetterWhen;
};

/**
 * @param label     "vs last 10", or null when no comparison is on
 * @param baseline  the baseline window's payload — null while it loads or fails
 */
export function compareBinder<T>(label: string | null, baseline: T | null) {
  return (
    select: (data: T) => MetricLike | null | undefined,
    betterWhen: BetterWhen = 'higher',
  ): TileComparison => ({
    // No label means no comparison, and a tile with a baseline but nothing to call
    // it would draw an unattributed arrow. Both halves have to be present.
    compare: label === null || baseline === null ? null : (select(baseline) ?? null),
    compareLabel: label,
    betterWhen,
  });
}
