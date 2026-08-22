import type { ReactNode } from 'react';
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
   * Set false to freeze a scrolling screen — a drag-to-reorder list needs the scroll
   * view out of the way while a row is under the finger (see `DragList`).
   */
  scrollEnabled?: boolean;
  style?: ViewStyle;
  contentStyle?: ViewStyle;
};

/** Standard screen shell: background color, safe-area bottom inset, optional scrolling. */
export function Screen({
  children,
  scroll = false,
  padded = true,
  footerInset = 0,
  safeTop = false,
  scrollEnabled = true,
  style,
  contentStyle,
}: ScreenProps) {
  const insets = useSafeAreaInsets();
  const pad = padded ? spacing.lg : 0;
  const bottomPad = pad + footerInset + insets.bottom;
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
