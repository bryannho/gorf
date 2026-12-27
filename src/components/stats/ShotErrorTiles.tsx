import { useFilters } from '../../hooks/useFilters';
import { useStatsApproach } from '../../hooks/useStats';
import { StatGrid } from '../StatGrid';
import { StatTile } from '../StatTile';
import { compareBinder } from './compareTile';

/**
 * Overview's error rates while "What cost you?" is off: counted per shot, not per hole.
 * They come from the approach stats, so this is its own component and that request is
 * only made when it is on screen.
 */
export function ShotErrorTiles() {
  const { filters, compareFilters, compareLabel } = useFilters();
  const { data } = useStatsApproach(filters);
  const baseline = useStatsApproach(compareFilters ?? filters, compareFilters !== null);
  const vs = compareBinder(compareLabel, compareFilters === null ? null : baseline.data);

  return (
    <StatGrid columns={2}>
      <StatTile
        label="Decision err"
        metric={data?.shotErrors.decisionErrorPct}
        {...vs((c) => c.shotErrors.decisionErrorPct, 'lower')}
      />
      <StatTile
        label="Execution err"
        metric={data?.shotErrors.executionErrorPct}
        {...vs((c) => c.shotErrors.executionErrorPct, 'lower')}
      />
    </StatGrid>
  );
}
