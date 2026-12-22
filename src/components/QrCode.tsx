import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { encodeQr } from '../group/qr';
import { colors, radii, spacing } from '../theme';

/** The quiet zone the spec requires around a code, in modules. */
const QUIET = 4;

type QrCodeProps = {
  value: string;
  /** Rendered width and height in points, quiet zone included. */
  size: number;
};

/**
 * A scannable code for the group-join link (B3), drawn from the hand-rolled encoder
 * in `src/group/qr.ts`. Ink on white — a QR code has to be dark on light to scan, and
 * this is chrome, not a metric, so it wears no ramp colour.
 *
 * Renders nothing when the value is too long to encode; the code and link beside it
 * always carry the same information.
 */
export function QrCode({ value, size }: QrCodeProps) {
  const path = useMemo(() => {
    const qr = encodeQr(value);
    if (!qr) return null;
    let d = '';
    qr.modules.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
      }),
    );
    return { d, extent: qr.size + QUIET * 2 };
  }, [value]);

  if (!path) return null;

  return (
    <View style={styles.frame} accessible accessibilityLabel="QR code for the group link">
      <Svg width={size} height={size} viewBox={`0 0 ${path.extent} ${path.extent}`}>
        <Path d={path.d} fill={colors.text} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: spacing.xxs,
    alignSelf: 'center',
  },
});
