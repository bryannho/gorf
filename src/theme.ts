/**
 * gorf design tokens.
 *
 * Every color, size, radius, and shadow in the app comes from here — see
 * CLAUDE.md "Styling". No inline hex values, no magic numbers in StyleSheet.
 */

const palette = {
  fairway900: '#06251B',
  fairway800: '#0B3D2E',
  fairway700: '#12563F',
  fairway600: '#1B7355',
  fairway500: '#2A9970',
  fairway300: '#7FCFAE',
  fairway100: '#DCF2E8',

  sand600: '#B08340',
  sand500: '#D9A441',
  sand200: '#F5E2BC',

  flag600: '#C0392B',
  flag500: '#E05B4B',
  flag200: '#F8D7D2',

  sky600: '#2B6CB0',
  sky500: '#4A90D9',
  sky200: '#D6E7F7',

  ink900: '#0E1512',
  ink700: '#2C3A34',
  ink500: '#5C6B64',
  ink400: '#8A9791',
  ink300: '#B7C1BC',
  ink200: '#DCE3DF',
  ink100: '#EDF1EF',
  ink50: '#F6F8F7',
  white: '#FFFFFF',
} as const;

export const colors = {
  // surfaces
  background: palette.ink50,
  surface: palette.white,
  surfaceAlt: palette.ink100,
  surfaceInverse: palette.fairway800,
  border: palette.ink200,
  borderStrong: palette.ink300,

  // text
  text: palette.ink900,
  textSecondary: palette.ink500,
  textMuted: palette.ink400,
  textInverse: palette.white,
  textOnPrimary: palette.white,

  // brand
  primary: palette.fairway700,
  primaryDark: palette.fairway800,
  primaryLight: palette.fairway100,
  primaryBorder: palette.fairway300,

  // semantic — shot quality / outcomes
  good: palette.fairway600,
  goodSoft: palette.fairway100,
  neutral: palette.sky600,
  neutralSoft: palette.sky200,
  bad: palette.sand600,
  badSoft: palette.sand200,
  disaster: palette.flag600,
  disasterSoft: palette.flag200,

  // states
  danger: palette.flag600,
  dangerSoft: palette.flag200,
  warning: palette.sand500,
  warningSoft: palette.sand200,
  success: palette.fairway600,
  successSoft: palette.fairway100,
  info: palette.sky500,
  infoSoft: palette.sky200,

  // chart series (ordered; used by BarRow / Sparkline)
  chart: [
    palette.fairway600,
    palette.sky600,
    palette.sand500,
    palette.flag500,
    palette.fairway300,
    palette.ink400,
  ] as string[],

  // misc
  scrim: 'rgba(6, 37, 27, 0.45)',
  transparent: 'transparent',
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radii = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 20,
  pill: 999,
} as const;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

export const fontSizes = {
  xs: 11,
  sm: 13,
  md: 15,
  lg: 17,
  xl: 20,
  xxl: 26,
  display: 34,
  hero: 44,
} as const;

export const typography = {
  display: { fontFamily: fonts.bold, fontSize: fontSizes.display, lineHeight: 40 },
  title: { fontFamily: fonts.bold, fontSize: fontSizes.xxl, lineHeight: 32 },
  heading: { fontFamily: fonts.semibold, fontSize: fontSizes.xl, lineHeight: 26 },
  subheading: { fontFamily: fonts.semibold, fontSize: fontSizes.lg, lineHeight: 22 },
  body: { fontFamily: fonts.regular, fontSize: fontSizes.md, lineHeight: 21 },
  bodyStrong: { fontFamily: fonts.medium, fontSize: fontSizes.md, lineHeight: 21 },
  caption: { fontFamily: fonts.regular, fontSize: fontSizes.sm, lineHeight: 18 },
  captionStrong: { fontFamily: fonts.medium, fontSize: fontSizes.sm, lineHeight: 18 },
  label: { fontFamily: fonts.semibold, fontSize: fontSizes.xs, lineHeight: 14, letterSpacing: 0.6 },
} as const;

export const shadows = {
  none: {},
  sm: {
    shadowColor: palette.ink900,
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  md: {
    shadowColor: palette.ink900,
    shadowOpacity: 0.09,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  lg: {
    shadowColor: palette.ink900,
    shadowOpacity: 0.14,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
} as const;

/** Non-touch element sizes that recur across the stats views. */
export const sizes = {
  barTrack: 8,
  barTrackTall: 12,
} as const;

/** Minimum touch target for in-round entry controls (CLAUDE.md "Styling"). */
export const hitSize = {
  min: 44,
  chip: 48,
  panelButton: 56,
  matrixCell: 72,
} as const;

export const theme = {
  colors,
  spacing,
  sizes,
  radii,
  fonts,
  fontSizes,
  typography,
  shadows,
  hitSize,
} as const;

export type Theme = typeof theme;
