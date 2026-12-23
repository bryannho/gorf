import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Polyline } from 'react-native-svg';

import type { PlaysLike } from '../geo/elevation';
import { screenOffset } from '../geo/holeMap';
import type { LatLng } from '../geo/math';
import { colors, mapOverlay, sizes, typography } from '../theme';
import { PlaysLikeFigure } from './PlaysLikeFigure';

/** One leg of the plan, worked out and ready to draw. */
export type PlanLeg = {
  key: string;
  yards: number;
  plays: PlaysLike | null;
  /** The label's height: a level shot has one figure, not two. */
  height: number;
  labelAt: LatLng;
  /** Solid, for the shot in hand. */
  lines: [LatLng, LatLng][];
  /** Or dotted, for the ones after it. */
  dots: LatLng[];
};

/** A spot on the ground, where it is on screen, and the view that puts it there. */
export type ScreenAnchor = {
  at: LatLng;
  x: number;
  y: number;
  view: { heading: number; metresPerPoint: number };
};

/** The corners of a target's brackets around (0, 0), as points on screen. */
export function bracketCorners(): [number, number][][] {
  const half = sizes.mapTargetHalf;
  const arm = half - sizes.mapTargetArm;
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => [
    [x * arm, y * half],
    [x * half, y * half],
    [x * half, y * arm],
  ]);
}

export function LegLabel({ leg }: { leg: PlanLeg }) {
  return (
    // Not collapsable: flattened away, a marker centres on its first child instead.
    <View collapsable={false} style={[styles.label, { height: leg.height }]}>
      <Text style={styles.yards}>{leg.yards}</Text>
      <PlaysLikeFigure plays={leg.plays} onMap />
    </View>
  );
}

/**
 * The plan drawn over the map rather than in it, for as long as a target is being dragged.
 *
 * The map library takes a line off the map and puts it back every time it changes, which
 * flickers at sixty changes a second. The map can't move under a target drag, so for that
 * long the same drawing can be ordinary views on top of it.
 */
export function PlanOverlay({
  anchor,
  legs,
  targets,
  greenDot,
}: {
  anchor: ScreenAnchor;
  legs: PlanLeg[];
  targets: LatLng[];
  greenDot: LatLng | null;
}) {
  const xy = (p: LatLng) => {
    const { dx, dy } = screenOffset(anchor.at, p, anchor.view);
    return { x: anchor.x + dx, y: anchor.y + dy };
  };
  const spot = (p: LatLng, size: number, key: string) => {
    const { x, y } = xy(p);
    return (
      <Circle
        key={key}
        cx={x}
        cy={y}
        r={size / 2}
        fill={mapOverlay.playLine}
        stroke={mapOverlay.halo}
        strokeWidth={sizes.ruleWidth}
      />
    );
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg style={StyleSheet.absoluteFill}>
        {legs.map((leg) => (
          <G key={leg.key}>
            {leg.lines.map((line, i) => (
              <Polyline
                key={`line-${i}`}
                points={line.map((p) => `${xy(p).x},${xy(p).y}`).join(' ')}
                stroke={mapOverlay.playLine}
                strokeWidth={sizes.mapStroke}
                strokeLinecap="round"
              />
            ))}
            {leg.dots.map((p, i) => (
              <Circle key={`dot-${i}`} cx={xy(p).x} cy={xy(p).y} r={sizes.mapPlanDot / 2} fill={mapOverlay.playLine} />
            ))}
          </G>
        ))}
        {greenDot ? spot(greenDot, sizes.mapGreenDot, 'green') : null}
        {targets.map((target, t) => {
          const { x, y } = xy(target);
          const corners = bracketCorners().map((c) => c.map(([dx, dy]) => `${x + dx},${y + dy}`).join(' '));
          return (
            <G key={`target-${t}`} fill="none" strokeLinecap="round" strokeLinejoin="round">
              {corners.map((points, i) => (
                <Polyline key={`halo-${i}`} points={points} stroke={mapOverlay.halo} strokeWidth={sizes.mapHalo} />
              ))}
              {corners.map((points, i) => (
                <Polyline key={`arm-${i}`} points={points} stroke={mapOverlay.target} strokeWidth={sizes.mapStroke} />
              ))}
              {spot(target, sizes.mapTargetDot, 'dot')}
            </G>
          );
        })}
      </Svg>
      {legs.map((leg) => {
        const { x, y } = xy(leg.labelAt);
        return (
          <View key={leg.key} style={[styles.at, { left: x - sizes.mapYardsWidth / 2, top: y - leg.height / 2 }]}>
            <LegLabel leg={leg} />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  at: { position: 'absolute' },
  // A fixed size, because the line opens by exactly this much.
  label: { width: sizes.mapYardsWidth, alignItems: 'center', justifyContent: 'center' },
  yards: { ...typography.yardage, ...mapOverlay.textHalo, color: colors.textInverse },
});
