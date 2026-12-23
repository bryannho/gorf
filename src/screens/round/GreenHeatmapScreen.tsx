import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMemo } from 'react';

import { EmptyState } from '../../components/EmptyState';
import { GreenHeatmap } from '../../components/GreenHeatmap';
import { Screen } from '../../components/Screen';
import { holeGeometry } from '../../geo/courseGeometry';
import { approachHeading, greenSurface, gridUnder } from '../../geo/greenSurface';
import { holePath } from '../../geo/holeMap';
import { pointInRings } from '../../geo/math';
import { useRoundGeo } from '../../hooks/useRoundGeo';
import type { RoundStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<RoundStackParamList, 'GreenHeatmap'>;

/**
 * The green's shape (gps-and-social-spec.md A6), opened from the hole map: high and low
 * ground, which way it runs, and the golfer once they are standing on it.
 */
export function GreenHeatmapScreen({ route }: Props) {
  const { fix, geometry, greens } = useRoundGeo();
  const hole = holeGeometry(geometry, route.params.holeNumber);
  const heading = useMemo(() => approachHeading(holePath(hole, hole?.greenCentre ?? null)), [hole]);
  const surface = useMemo(() => {
    const grid = hole && gridUnder(greens, hole.greenPolygons);
    return grid ? greenSurface(grid, hole.greenPolygons, heading ?? 0) : null;
  }, [greens, heading, hole]);

  if (!hole || !surface) {
    // The button isn't shown without a map, so this is only a course map changing underneath.
    return (
      <Screen>
        <EmptyState title="No green map for this hole" />
      </Screen>
    );
  }
  const onGreen = fix !== null && pointInRings(fix, hole.greenPolygons.flat());
  return (
    <Screen>
      <GreenHeatmap
        surface={surface}
        // With no hole line nothing says which side is the front.
        facing={heading !== null}
        golfer={onGreen ? { ...surface.place(fix), accuracyM: fix.accuracyM } : null}
      />
    </Screen>
  );
}
