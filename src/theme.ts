/**
 * gorf design tokens — the **Yardage Book** direction (ui-primer.md).
 *
 * Every color, size, radius, and shadow in the app comes from here — see
 * CLAUDE.md "Styling". No inline hex values, no magic numbers in StyleSheet.
 *
 * Two ideas carry the whole design:
 *
 * 1. **Colour is the metric.** The schema grades outcomes GOOD/NEUTRAL/BAD/DISASTER,
 *    and the palette paints that ladder with the ladder golfers already read —
 *    fairway → rough → bunker → hazard. Hue walks green → olive → ochre → clay and
 *    luminance falls the whole way, so the order survives greyscale. Chrome is drawn
 *    in ink, never in green, which is what keeps green meaning *good* rather than
 *    meaning *gorf*.
 * 2. **The display face announces; the mono reports.** Big Shoulders is the headline
 *    tier only. Every figure inside a chart is IBM Plex Mono. Keeping the display
 *    face out of the charts is what stops it becoming a texture.
 *
 * No dark mode, on purpose: this app gets used at noon on an exposed tee box.
 */

const palette = {
  // ── OUTCOME RAMP — where the ball ended up. Good → Disaster.
  fairway: '#17694A',
  fairwayTint: '#D4E7DC',
  fairwayLite: '#3FA87C', // on ink only
  fairwayDeep: '#0E4A33', // eagle+, and strokes on the green blob
  rough: '#6E8140',
  roughTint: '#E1E6CF',
  roughLite: '#93A94E', // on ink only
  roughInk: '#55672E', // rough as TEXT on paper (contrast)
  sand: '#C0871F',
  sandTint: '#F2E4C4',
  sandLite: '#CE9A33', // on ink only
  sandInk: '#8B6011', // sand as TEXT on paper (contrast)
  hazard: '#A93B2B',
  hazardTint: '#F2D8D3',
  hazardLite: '#C6604D', // on ink only

  // ── SLOPE — which way the ground goes to the green. Kept off the outcome ramp's reds and
  //    greens: uphill isn't bad and downhill isn't good. Warm climbs, cool falls.
  climb: '#F5BE55', // on imagery
  climbInk: '#8B6011', // on paper
  drop: '#9AD4F7', // on imagery
  dropInk: '#2A6485', // on paper

  // ── INK & PAPER
  paper: '#ECEFEA', // app background — cool dew-grey, deliberately not white
  paper2: '#E2E7E1', // recessed / bar tracks / unselected chips
  white: '#FFFFFF', // raised surfaces, now a signal rather than the default
  ink: '#14211C', // primary text AND the board fill
  ink2: '#3D4B44', // secondary text
  ink3: '#74827A', // muted text, counts
  rule: '#CBD4CB', // hairline rules, grid lines
  rule2: '#A9B5AB', // stronger rule, `—` no-data glyph
  onInk: '#F0F4EE', // text on the board
  onInk2: '#93A69B', // muted text on the board
} as const;

/**
 * The `-Ink` suffixed values exist because `sand` and `rough` are legible as **fills**
 * but fall below 4.5:1 as **text** on paper. Use `sand`/`rough` for bars, swatches and
 * strokes; use `sandInk`/`roughInk` when the same idea is a text colour.
 *
 * The `-Lite` values exist because the base ramp is too dark to read on the ink
 * board. They are for board content only.
 */
export const colors = {
  // surfaces
  background: palette.paper,
  surface: palette.white,
  surfaceAlt: palette.paper2,
  /** The board — one inked panel per screen, maximum. */
  surfaceInverse: palette.ink,
  border: palette.rule,
  borderStrong: palette.rule2,

  // text
  text: palette.ink,
  textSecondary: palette.ink2,
  textMuted: palette.ink3,
  textInverse: palette.onInk,
  textInverseMuted: palette.onInk2,
  textOnPrimary: palette.white,

  // brand — green survives on exactly two pieces of chrome (primer §11.1): the
  // Start-a-round CTA and the active tab. Everywhere else chrome is ink.
  primary: palette.fairway,
  primaryDark: palette.fairwayDeep,
  primaryLight: palette.fairwayTint,
  primaryBorder: palette.fairway,

  // semantic — shot quality / outcomes. The ramp.
  good: palette.fairway,
  goodSoft: palette.fairwayTint,
  goodDeep: palette.fairwayDeep,
  neutral: palette.rough,
  neutralSoft: palette.roughTint,
  bad: palette.sand,
  badSoft: palette.sandTint,
  disaster: palette.hazard,
  disasterSoft: palette.hazardTint,

  /** The ramp as *text* on paper — `neutral` and `bad` are too pale to read at size. */
  neutralInk: palette.roughInk,
  badInk: palette.sandInk,

  /** The ramp as content on the ink board, where the base stops being legible. */
  goodOnInk: palette.fairwayLite,
  neutralOnInk: palette.roughLite,
  badOnInk: palette.sandLite,
  disasterOnInk: palette.hazardLite,

  // states
  danger: palette.hazard,
  dangerSoft: palette.hazardTint,
  warning: palette.sand,
  warningSoft: palette.sandTint,
  success: palette.fairway,
  successSoft: palette.fairwayTint,
  info: palette.rough,
  infoSoft: palette.roughTint,

  // chart series — ordered and semantic, no longer arbitrary
  chart: [palette.fairway, palette.rough, palette.sand, palette.hazard, palette.ink3] as string[],

  // slope arrows on paper; the map's own are in `mapOverlay`
  slopeUp: palette.climbInk,
  slopeDown: palette.dropInk,

  // misc
  scrim: 'rgba(20, 33, 28, 0.45)',
  transparent: 'transparent',
} as const;

/**
 * The approach matrix's four heat steps, plus the centre cell.
 *
 * One warm hue in four steps, pale enough that cell text stays `ink2` at *every*
 * level — which is what removed the old "text on heat" inversion rather than
 * restyling it. They live here rather than in the component because every colour in
 * the app comes from this file (CLAUDE.md "Styling"); the *scale* that maps a share
 * onto one of them stays in `matrixHeat.ts`, where its reasoning is.
 */
export const matrixHeat = {
  level0: '#FBF4E6',
  level1: '#F6EBD5',
  level2: '#EFDDB4',
  level3: '#E6CE96',
  /** The target, and the one cell whose colour never depends on the data. */
  centre: '#D6E9DE',
  centreLabel: '#4C7A63',
  /** The per-cell count — a step muted from `ink3`, so it sits under the figure. */
  count: '#8D998F',
} as const;

/**
 * Ink-board line and grid strokes. The `E` gridline is drawn brighter than the rest
 * so even par reads as the anchor rather than as one tick among three.
 */
export const boardStrokes = {
  grid: 'rgba(255, 255, 255, 0.09)',
  gridAnchor: 'rgba(255, 255, 255, 0.20)',
  /** Deliberately quieter than the markers — that is what makes their colour readable. */
  trendLine: 'rgba(240, 244, 238, 0.42)',
} as const;

/**
 * The hole map's overlays, drawn over satellite imagery (Phase 13).
 *
 * Imagery is dark and busy, so outlines take the *on-ink* ramp — the same reasoning
 * as the board — and fills stay translucent enough that the grass underneath still
 * reads. The ramp keeps its meaning here: bunkers are sand and water is the hazard
 * clay, exactly as a BAD and a DISASTER drive are on the stats tabs. The green is
 * the one fairway-green outline, because it is the target.
 */
export const mapOverlay = {
  greenStroke: palette.fairwayLite,
  greenFill: 'rgba(63, 168, 124, 0.22)',
  fairwayStroke: 'rgba(147, 169, 78, 0.75)',
  fairwayFill: 'rgba(147, 169, 78, 0.08)',
  teeStroke: palette.onInk2,
  teeFill: 'rgba(147, 166, 155, 0.18)',
  bunkerStroke: palette.sandLite,
  bunkerFill: 'rgba(206, 154, 51, 0.30)',
  waterStroke: palette.hazardLite,
  waterFill: 'rgba(198, 96, 77, 0.28)',
  /** The line of play: solid for the shot in hand, dotted for the ones after it. */
  playLine: palette.onInk,
  slopeUp: palette.climb,
  slopeDown: palette.drop,
  /** The target's corner brackets and centre dot. */
  target: palette.onInk,
  /** Dark edge under light marks and figures, which have no box: they cross bright sand. */
  halo: 'rgba(20, 33, 28, 0.7)',
  textHalo: {
    textShadowColor: 'rgba(20, 33, 28, 0.95)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 4,
  },
  /** Shot dots: ink on a light disc, legible on any grass. */
  markerFill: palette.ink,
  markerRing: palette.onInk,
  /** Behind the attribution, so it reads over bright sand or dark trees alike. */
  attributionScrim: 'rgba(20, 33, 28, 0.55)',
  /** Behind the controls that float on the map. */
  labelScrim: 'rgba(20, 33, 28, 0.78)',
} as const;

/**
 * The green heatmap: low ground to high, on paper. The slope arrows' blue and amber with
 * a neutral middle, and like them off the outcome ramp, since high isn't good or bad.
 * Each arm darkens toward its end, so low and high part from the middle in greyscale too.
 */
export const greenHeat = {
  bands: ['#5B97C0', '#84B1D0', '#ABCBDF', '#D2E0E4', '#F1E7CF', '#F2D49A', '#EBBD66', '#DDA23A'],
  edge: palette.ink,
  arrow: palette.ink,
  you: palette.ink,
  youRing: palette.white,
  accuracy: 'rgba(20, 33, 28, 0.35)',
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
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

/**
 * Weight lives in the family name, not in `fontWeight` — RN registers these faces
 * under their full names, and adding `fontWeight` alongside breaks resolution on
 * Android (primer §3).
 */
export const fonts = {
  /** Display tier — headline figures and screen titles only, never below 20px. */
  display: 'BigShouldersDisplay_700Bold',
  displayHeavy: 'BigShouldersDisplay_800ExtraBold',
  /** Data tier — every figure inside a chart, plus all labels. */
  mono: 'IBMPlexMono_400Regular',
  monoMedium: 'IBMPlexMono_500Medium',
  monoSemibold: 'IBMPlexMono_600SemiBold',
  /** Interface tier — every sentence a golfer reads. */
  regular: 'InstrumentSans_400Regular',
  medium: 'InstrumentSans_500Medium',
  semibold: 'InstrumentSans_600SemiBold',
  bold: 'InstrumentSans_600SemiBold',
} as const;

export const fontSizes = {
  xs: 9,
  sm: 11,
  md: 13,
  lg: 15.5,
  xl: 19,
  xxl: 26,
  display: 36,
  hero: 72,
} as const;

/**
 * `lineHeight` and `letterSpacing` are absolute in RN, not ratios or `em` — the
 * values below are already converted from the mockup's CSS.
 *
 * **Display leading is never tighter than the font size.** The mockup runs Big
 * Shoulders at a 0.8 line-height, which CSS renders by letting the glyphs overflow
 * their box. RN *clips* to the box instead, which docks the bottom off a figure like
 * `+6.0` and renders it `+6.U`. These are single-line figures, so leading equal to
 * the size looks identical and simply stops cutting them. Every Big Shoulders role
 * also carries `includeFontPadding: false`, which is what keeps the extra leading
 * from reappearing as space on Android.
 */
const noPad = { includeFontPadding: false } as const;

export const typography = {
  // ── Display tier: Big Shoulders. Headline figures and screen titles ONLY.
  hero: { fontFamily: fonts.displayHeavy, fontSize: 72, lineHeight: 74, ...noPad },
  screenTitle: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 32,
    letterSpacing: 0.6,
    ...noPad,
  },
  /**
   * The logotype, set lowercase — see ui-primer §14.11. Negative tracking because
   * Big Shoulders' lowercase is condensed and open by default; closing it up is what
   * turns four letters into a mark rather than a word that happens to be green.
   */
  wordmark: {
    fontFamily: fonts.displayHeavy,
    fontSize: 32,
    lineHeight: 34,
    letterSpacing: -0.8,
    ...noPad,
  },
  statValue: { fontFamily: fonts.display, fontSize: 36, lineHeight: 38, ...noPad },
  statValueSm: { fontFamily: fonts.display, fontSize: 26, lineHeight: 28, ...noPad },
  roundScore: { fontFamily: fonts.display, fontSize: 46, lineHeight: 48, ...noPad },
  /** Yardages in a round, on the map and under it: the number the club comes from. */
  yardageLg: { fontFamily: fonts.displayHeavy, fontSize: 32, lineHeight: 34, ...noPad },
  yardage: { fontFamily: fonts.displayHeavy, fontSize: 28, lineHeight: 30, ...noPad },
  yardageSm: { fontFamily: fonts.display, fontSize: 20, lineHeight: 22, ...noPad },

  // ── Data tier: IBM Plex Mono. Every figure inside a chart, plus all labels.
  eyebrow: { fontFamily: fonts.monoSemibold, fontSize: 11, lineHeight: 14, letterSpacing: 1.3 },
  label: { fontFamily: fonts.monoSemibold, fontSize: 10.5, lineHeight: 13, letterSpacing: 0.9 },
  figure: { fontFamily: fonts.monoSemibold, fontSize: 15, lineHeight: 18, letterSpacing: -0.3 },
  figureLg: { fontFamily: fonts.monoSemibold, fontSize: 20, lineHeight: 23, letterSpacing: -0.4 },
  count: { fontFamily: fonts.monoMedium, fontSize: 10, lineHeight: 13, letterSpacing: 0.3 },

  // ── Interface tier: Instrument Sans. Every sentence a golfer reads.
  body: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 21 },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 21 },
  itemTitle: { fontFamily: fonts.semibold, fontSize: 16.5, lineHeight: 20, letterSpacing: -0.1 },

  // ── Interface, larger. Auth and settings screens carry real sentences and headings
  //    at a size the four stats tabs never need.
  title: { fontFamily: fonts.display, fontSize: 30, lineHeight: 32, letterSpacing: 0.6, ...noPad },
  heading: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.1 },
  subheading: { fontFamily: fonts.semibold, fontSize: 15.5, lineHeight: 20, letterSpacing: -0.1 },
  bodyLg: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  caption: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  captionStrong: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 },
} as const;

export const shadows = {
  none: {},
  sm: {
    shadowColor: palette.ink,
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  md: {
    shadowColor: palette.ink,
    shadowOpacity: 0.09,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  lg: {
    shadowColor: palette.ink,
    shadowOpacity: 0.14,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
} as const;

/** Non-touch element sizes that recur across the stats views. */
export const sizes = {
  barTrack: 9,
  /** The stacked distribution ribbon. */
  barTrackTall: 16,
  /**
   * NOT `StyleSheet.hairlineWidth`. A 1px CSS rule at DPR 3 is 3 device pixels;
   * `hairlineWidth` is 1, which makes the ruled grid roughly three times fainter
   * than the mockup and the structure disappears (primer §10).
   */
  ruleWidth: 1,
  gridCellPadV: 11,
  gridCellPadH: 10,
  barRowHeight: 30,
  /** A figure column in the round's cause table: wide enough for its heading. */
  causeColumn: 76,
  /** Scorecard strip markers — glyph only, no score inside. */
  markerXs: 9,
  /** Hole-map outline weight. Heavier than a rule: it sits on photography. */
  mapStroke: 2,
  /** The shots after this one, dotted: a dot as wide as the solid line looks, and its pitch. */
  mapPlanDot: 2.5,
  mapPlanDotPitch: 7,
  /** Clear ground between a line's end and whatever it runs up to. */
  mapLineGap: 5,
  /** Apple's own dot for where you are, edge to edge. */
  mapYouDot: 22,
  mapGreenDot: 6,
  /** How far Apple's logo sits above its padding, over what our own credit does. */
  mapLogoDrop: 6,
  /** The map credit's line, kept whether or not there is one, so what's above it stays put. */
  mapCreditHeight: 14,
  /** The hole map's target: middle to bracket, a bracket's arm, its centre dot, the dark
      edge under it, and its grab area. */
  mapTargetHalf: 15.5,
  mapTargetArm: 8,
  mapTargetDot: 5,
  mapHalo: 5,
  mapTargetHit: 72,
  /** A leg's yardage, sized up front: the line opens by exactly this much around it. */
  mapYardsWidth: 52,
  mapYardsHeight: 30,
  mapPlaysHeight: 22,
  /** The least line worth drawing either side of a yardage. */
  mapStub: 10,
  slopeArrow: 14,
  /** The green heatmap's arrows: length by slope between two limits, barb, and line. */
  greenArrow: { min: 12, max: 34, perPercent: 4, head: 4, stroke: 1.75 },
  /** The handle at the top of the shot-entry sheet. */
  grabberWidth: 36,
  grabberHeight: 4,
  /** Shot dots on the hole map. */
  mapDot: 20,
  mapDotRing: 2,
  /** The group card's left margin: hole number, then par, then one column per golfer. */
  groupHoleColumn: 40,
  groupParColumn: 32,
  groupRow: 36,
  groupHeadRow: 28,
  /** The join QR code, quiet zone included. Big enough to scan from a cart seat. */
  qrCode: 184,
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
  matrixHeat,
  boardStrokes,
  mapOverlay,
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
