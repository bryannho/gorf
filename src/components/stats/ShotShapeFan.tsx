import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect, Text as SvgText } from 'react-native-svg';

import { colors, fonts, spacing } from '../../theme';
import type { DirectionBreakdown } from '../../types/stats';
import { hasValue } from './statsDisplay';

type ShotShapeFanProps = {
  distribution: DirectionBreakdown[];
};

const VIEW_W = 340;
const VIEW_H = 96;

/**
 * The Driving tab's shot-shape fan: left / centre / right, drawn as a dispersion
 * cone rather than three bars.
 *
 * The five zones are a **gradient, not a category map** (ui-primer §11.2). Sand at
 * the edges means "furthest offline", not "bad" — which is why this doesn't use
 * `DRIVE_DIRECTION_COLORS`, where left and right are both rough because both are
 * simply off the short grass. Two different questions, two different paints.
 *
 * Colour is not the only channel: each zone carries its share and its name.
 */
export function ShotShapeFan({ distribution }: ShotShapeFanProps) {
  const [width, setWidth] = useState(0);
  const height = width > 0 ? (width * VIEW_H) / VIEW_W : 0;

  const lookup = new Map(distribution.map((row) => [row.direction, row]));
  const zones = [
    { key: 'LEFT' as const, label: 'LEFT', x: 86 },
    { key: 'CENTER' as const, label: 'CENTRE', x: 170 },
    { key: 'RIGHT' as const, label: 'RIGHT', x: 254 },
  ];

  return (
    <View
      style={[styles.wrap, height > 0 && { height }]}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={describeFan(distribution)}
    >
      {width > 0 ? (
        <Svg width={width} height={height} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}>
          <Defs>
            <ClipPath id="fanclip">
              <Path d="M170 92 L44 12 A200 200 0 0 1 296 12 Z" />
            </ClipPath>
          </Defs>

          <G clipPath="url(#fanclip)">
            <Rect x={44} y={0} width={42} height={96} fill={colors.badSoft} />
            <Rect x={86} y={0} width={42} height={96} fill={colors.neutralSoft} />
            <Rect x={128} y={0} width={84} height={96} fill={colors.goodSoft} />
            <Rect x={212} y={0} width={42} height={96} fill={colors.neutralSoft} />
            <Rect x={254} y={0} width={46} height={96} fill={colors.badSoft} />
          </G>

          <Path
            d="M170 92 L44 12 A200 200 0 0 1 296 12 Z"
            fill="none"
            stroke={colors.border}
            strokeWidth={1}
          />
          {/* The two lines that separate centre from the misses — the fairway edges. */}
          <Path d="M128 92 V26 M212 92 V26" stroke={colors.surface} strokeWidth={1.4} opacity={0.9} />

          {zones.map((zone) => {
            const row = lookup.get(zone.key);
            const centre = zone.key === 'CENTER';
            const observed = hasValue(row?.share);
            return (
              <G key={zone.key}>
                <SvgText
                  x={zone.x}
                  y={centre ? 62 : 66}
                  textAnchor="middle"
                  fontFamily={fonts.display}
                  fontSize={centre ? 34 : 27}
                  fill={
                    !observed ? colors.borderStrong : centre ? colors.good : colors.badInk
                  }
                >
                  {observed ? `${Math.round((row?.share.value as number) * 100)}%` : '—'}
                </SvgText>
                <SvgText
                  x={zone.x}
                  y={centre ? 77 : 79}
                  textAnchor="middle"
                  fontFamily={fonts.mono}
                  fontSize={8.5}
                  letterSpacing={1}
                  fill={centre ? colors.textSecondary : colors.textMuted}
                >
                  {zone.label}
                </SvgText>
              </G>
            );
          })}

          <Circle cx={170} cy={92} r={3.6} fill={colors.text} />
        </Svg>
      ) : null}
    </View>
  );
}

function describeFan(distribution: DirectionBreakdown[]): string {
  const parts = distribution.map((row) => {
    const name = row.direction === 'CENTER' ? 'centre' : row.direction.toLowerCase();
    if (!hasValue(row.share)) return `${name}: no data`;
    return `${name} ${Math.round((row.share.value as number) * 100)} percent`;
  });
  return `Shot shape — ${parts.join(', ')}`;
}

const styles = StyleSheet.create({
  wrap: { width: '100%', marginBottom: spacing.xs },
});
