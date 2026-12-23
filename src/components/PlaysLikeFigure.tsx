import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { PlaysLike } from '../geo/elevation';
import { colors, mapOverlay, sizes, spacing, typography } from '../theme';

const ARROW = { up: 'M7 12V3M3 7l4-4 4 4', down: 'M7 2v9M3 7l4 4 4-4' };

/**
 * The plays-like yardage: an arrow for the way the ground goes, then the number (A5),
 * amber when it climbs and blue when it drops.
 * Nothing when the shot is level, since the real yardage already says it.
 */
export function PlaysLikeFigure({ plays, onMap = false }: { plays: PlaysLike | null; onMap?: boolean }) {
  if (!plays || plays.change === 0) return null;
  const up = plays.change > 0;
  const arrow = up ? ARROW.up : ARROW.down;
  const from = onMap ? mapOverlay : colors;
  const color = up ? from.slopeUp : from.slopeDown;
  const line = { strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <View style={styles.row}>
      <Svg width={sizes.slopeArrow} height={sizes.slopeArrow} viewBox="0 0 14 14" fill="none">
        {onMap ? <Path d={arrow} stroke={mapOverlay.halo} strokeWidth={5} {...line} /> : null}
        <Path d={arrow} stroke={color} strokeWidth={2} {...line} />
      </Svg>
      <Text style={[styles.yards, onMap && mapOverlay.textHalo, { color }]}>{plays.yards}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  yards: typography.yardageSm,
});
