import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, View } from 'react-native';

import { colors, radii, shadows, sizes, spacing } from '../theme';

type RoundSheetProps = {
  open: boolean;
  onClose: () => void;
  /** Where the sheet's top edge rests when open, from the top of the screen. */
  top: number;
  /** The part that can be dragged: the grabber and whatever sits beside it. */
  header: ReactNode;
  children: ReactNode;
};

const OPEN_MS = 260;
const CLOSE_MS = 200;
/** Dragged this far, or flicked this fast, a release closes rather than springs back. */
const CLOSE_DRAG = 90;
const CLOSE_SPEED = 0.6;

/**
 * The shot-entry sheet over the hole map. Hand-rolled on `Animated`: one sheet, one
 * resting place, no dependency.
 *
 * Only the header drags, so a swipe on the entry panel still scrolls it. The strip of
 * map left showing above closes it too, and nothing else does — logging a shot leaves
 * it open. Its contents stay mounted while it is closed.
 */
export function RoundSheet({ open, onClose, top, header, children }: RoundSheetProps) {
  const [height, setHeight] = useState(0);
  const y = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);

  useEffect(() => {
    if (height === 0) return;
    if (!placed.current) {
      // First layout: put it where it belongs without playing the slide.
      placed.current = true;
      y.setValue(open ? 0 : height);
      return;
    }
    Animated.timing(y, {
      toValue: open ? 0 : height,
      duration: open ? OPEN_MS : CLOSE_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [open, height, y]);

  const close = useRef(onClose);
  close.current = onClose;
  const pan = useMemo(
    () =>
      PanResponder.create({
        // Taps go to the header's own buttons; only a downward drag is ours.
        onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && g.dy > Math.abs(g.dx),
        onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > CLOSE_DRAG || g.vy > CLOSE_SPEED) close.current();
          else Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
        },
        onPanResponderTerminate: () =>
          Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start(),
      }),
    [y],
  );

  return (
    <>
      {open ? (
        <Pressable
          style={[styles.above, { height: top }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Back to the map"
        />
      ) : null}
      <Animated.View
        style={[styles.sheet, { top, opacity: height === 0 ? 0 : 1, transform: [{ translateY: y }] }]}
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        pointerEvents={open ? 'auto' : 'none'}
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
      >
        <View {...pan.panHandlers} style={styles.header}>
          <View style={styles.grabber} />
          {header}
        </View>
        <View style={styles.body}>{children}</View>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  above: { position: 'absolute', left: 0, right: 0, top: 0 },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.background,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    ...shadows.lg,
  },
  header: {
    paddingTop: spacing.sm,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  grabber: {
    alignSelf: 'center',
    width: sizes.grabberWidth,
    height: sizes.grabberHeight,
    borderRadius: radii.pill,
    backgroundColor: colors.borderStrong,
  },
  body: { flex: 1 },
});
