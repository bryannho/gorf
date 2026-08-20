import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';

import { colors, fonts, fontSizes } from '../theme';

/** One header look across every stack, so the tabs read as one app. */
export const stackScreenOptions: NativeStackNavigationOptions = {
  headerStyle: { backgroundColor: colors.background },
  headerShadowVisible: false,
  headerTintColor: colors.primary,
  headerTitleStyle: { fontFamily: fonts.semibold, fontSize: fontSizes.lg, color: colors.text },
  contentStyle: { backgroundColor: colors.background },
};
