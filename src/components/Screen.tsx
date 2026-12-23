import { createContext, useContext, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, spacing } from '../theme';

type ScreenProps = {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  /** Extra bottom padding so content clears a docked footer. */
  footerInset?: number;
  /**
   * Apply the top safe-area inset. Needed only on screens with no stack header —
   * with one, the header already reserves that space.
   */
  safeTop?: boolean;
  /**
   * Apply the bottom safe-area inset. Turn it off when the screen docks its own
   * filled footer: the fill has to run to the bezel, so the inset belongs to the
   * footer's own padding. Left on, it pads the screen *around* the footer and the
   * page background shows through under it as a stripe.
   */
  safeBottom?: boolean;
  /**
   * Set false to freeze a scrolling screen — a drag-to-reorder list needs the scroll
   * view out of the way while a row is under the finger (see `DragList`).
   */
  scrollEnabled?: boolean;
  /** Scroll a focused field clear of the keyboard, for fields low on a long screen (iOS). */
  avoidKeyboard?: boolean;
  style?: ViewStyle;
  contentStyle?: ViewStyle;
};

/**
 * True when something docked below the navigator — the invite bar in the round flow —
 * already owns the home-indicator inset. The screen then stops padding for it, or the
 * inset would show as a dead band above the bar.
 */
export const BarBelowContext = createContext(false);

/** Standard screen shell: background color, safe-area bottom inset, optional scrolling. */
export function Screen({
  children,
  scroll = false,
  padded = true,
  footerInset = 0,
  safeTop = false,
  safeBottom = true,
  scrollEnabled = true,
  avoidKeyboard = false,
  style,
  contentStyle,
}: ScreenProps) {
  const insets = useSafeAreaInsets();
  const barBelow = useContext(BarBelowContext);
  const pad = padded ? spacing.lg : 0;
  const bottomPad = pad + footerInset + (safeBottom && !barBelow ? insets.bottom : 0);
  const topPad = pad + (safeTop ? insets.top : 0);

  if (scroll) {
    return (
      <ScrollView
        style={[styles.root, style]}
        contentContainerStyle={[
          { paddingHorizontal: pad, paddingTop: topPad, paddingBottom: bottomPad },
          contentStyle,
        ]}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={scrollEnabled}
        automaticallyAdjustKeyboardInsets={avoidKeyboard}
      >
        {children}
      </ScrollView>
    );
  }

  return (
    <View
      style={[
        styles.root,
        { paddingHorizontal: pad, paddingTop: topPad, paddingBottom: bottomPad },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
});
