import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';

import { colors, typography } from '../theme';

/** One header look across every stack, so the tabs read as one app. */
export const stackScreenOptions: NativeStackNavigationOptions = {
  headerStyle: { backgroundColor: colors.background },
  headerShadowVisible: false,
  // Chrome is ink, not green (ui-primer §2). The back chevron included.
  headerTintColor: colors.text,
  headerTitleStyle: { ...typography.serifTitleSm, color: colors.text },
  contentStyle: { backgroundColor: colors.background },
};
