import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Path } from 'react-native-svg';

import { MAX_BANDS, type GreenSurface, type SlopeArrow } from '../geo/greenSurface';
import type { XY } from '../geo/math';
import { colors, greenHeat, radii, sizes, spacing, typography } from '../theme';

type Props = {
  surface: GreenSurface;
  /** Whether up the page is known to be the direction of play, so front and back can be named. */
  facing: boolean;
  /** Where the golfer is on the page, in metres, when they are on the green. */
  golfer: (XY & { accuracyM: number }) | null;
};

/** What FRONT or BACK takes, with its gap from the green. */
const SIDE_HEIGHT = typography.eyebrow.lineHeight + spacing.sm;
/** Metres. Bands are drawn a cell at a time, and this closes the hairlines between cells. */
const SEAM_M = 0.1;

/** The colours for this many bands, from the middle out: a nearly flat green looks it. */
function bandColors(count: number): readonly string[] {
  const from = Math.floor((MAX_BANDS - count) / 2);
  return greenHeat.bands.slice(from, from + count);
}

/** An arrow in screen points, longer for more slope. */
function arrowPath({ at, way, percent }: SlopeArrow, scale: number): string {
  const { min, max, perPercent, head } = sizes.greenArrow;
  const half = Math.min(max, min + percent * perPercent) / 2;
  const x = at.x * scale;
  const y = at.y * scale;
  const tip = { x: x + way.x * half, y: y + way.y * half };
  const barb = (side: 1 | -1) =>
    `${tip.x - (way.x + side * way.y) * head} ${tip.y - (way.y - side * way.x) * head}`;
  return `M${x - way.x * half} ${y - way.y * half}L${tip.x} ${tip.y}M${barb(1)}L${tip.x} ${tip.y}L${barb(-1)}`;
}

/**
 * A green filled with height bands, low to high in blue to amber, with arrows the way a ball
 * rolls (A6). As large as the screen allows, the direction of play up the page.
 */
export function GreenHeatmap({ surface, facing, golfer }: Props) {
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const { width, height, outline, bands, arrows, fallFt } = surface;
  const fills = bandColors(bands.length);
  const edge = sizes.mapStroke;
  const scale = Math.min((room.width - 2 * edge) / width, (room.height - 2 * (edge + SIDE_HEIGHT)) / height);
  const fall = `${fallFt.toFixed(1)} ft`;

  return (
    <View style={styles.root}>
      <View style={styles.legend} accessible accessibilityLabel={`${fall} from the lowest point to the highest`}>
        <Text style={styles.label}>LOW</Text>
        <View style={styles.ramp}>
          {fills.map((color) => (
            <View key={color} style={[styles.swatch, { backgroundColor: color }]} />
          ))}
        </View>
        <Text style={styles.label}>HIGH</Text>
        <Text style={styles.fall}>{fall}</Text>
      </View>

      <View
        style={styles.green}
        onLayout={(e) => {
          const { width: w, height: h } = e.nativeEvent.layout;
          setRoom((r) => (r.width === w && r.height === h ? r : { width: w, height: h }));
        }}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`The green, with arrows pointing downhill.${golfer ? ' You are on it.' : ''}`}
      >
        {scale > 0 && facing ? <Text style={styles.side}>BACK</Text> : null}
        {scale > 0 ? (
          <Svg width={width * scale + 2 * edge} height={height * scale + 2 * edge}>
            <Defs>
              <ClipPath id="green">
                <Path d={outline} clipRule="evenodd" />
              </ClipPath>
            </Defs>
            <G x={edge} y={edge}>
              <G scale={scale}>
                <G clipPath="url(#green)">
                  {bands.map((d, i) => (
                    <Path
                      key={i}
                      d={d}
                      fill={fills[i]}
                      fillRule={i === 0 ? 'evenodd' : 'nonzero'}
                      stroke={fills[i]}
                      strokeWidth={SEAM_M}
                    />
                  ))}
                </G>
                <Path d={outline} fill="none" stroke={greenHeat.edge} strokeWidth={edge / scale} strokeLinejoin="round" />
              </G>
              <Path
                d={arrows.map((a) => arrowPath(a, scale)).join('')}
                fill="none"
                stroke={greenHeat.arrow}
                strokeWidth={sizes.greenArrow.stroke}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {golfer ? (
                <>
                  {/* How sure the phone is, which on a green is a good part of it. */}
                  <Circle
                    cx={golfer.x * scale}
                    cy={golfer.y * scale}
                    r={golfer.accuracyM * scale}
                    fill="none"
                    stroke={greenHeat.accuracy}
                    strokeWidth={sizes.mapStroke}
                  />
                  <Circle
                    cx={golfer.x * scale}
                    cy={golfer.y * scale}
                    r={sizes.mapYouDot / 2}
                    fill={greenHeat.you}
                    stroke={greenHeat.youRing}
                    strokeWidth={sizes.mapDotRing * 2}
                  />
                </>
              ) : null}
            </G>
          </Svg>
        ) : null}
        {scale > 0 && facing ? <Text style={styles.side}>FRONT</Text> : null}
      </View>
      <Text style={styles.credit}>USGS lidar · © OpenStreetMap</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, gap: spacing.sm },
  legend: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { ...typography.label, color: colors.textSecondary },
  ramp: { flex: 1, flexDirection: 'row', borderRadius: radii.sm, overflow: 'hidden' },
  swatch: { flex: 1, height: sizes.barTrackTall },
  fall: { ...typography.yardage, color: colors.text, marginLeft: spacing.sm },
  side: { ...typography.eyebrow, color: colors.textSecondary, textAlign: 'center' },
  green: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  credit: { ...typography.count, color: colors.textMuted, textAlign: 'center' },
});
