import type { ReactNode } from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

import { colors } from '../theme';

export type IconName =
  | 'gear'
  | 'target'
  | 'drive'
  | 'grid'
  | 'scorecard'
  | 'list'
  | 'friends'
  | 'green'
  | 'recentre';

type IconProps = {
  name: IconName;
  size?: number;
  color?: string;
};

/**
 * Hand-drawn SVG icons.
 *
 * Text glyphs are fine for the arrows and chevrons the app uses, but only where the
 * loaded font actually has them. Inter has no U+2699 GEAR, so `⚙` rendered as tofu —
 * an icon that silently degrades to a "?" box is worse than a few SVG paths.
 *
 * Add to this sparingly: a real icon dependency is still not worth it (§2.1).
 */
export function Icon({ name, size = 24, color = colors.textSecondary }: IconProps) {
  switch (name) {
    case 'gear':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M19.4 13a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.7 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.7a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.7a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.3 9v.01a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 13Z"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx={12} cy={12} r={3} stroke={color} strokeWidth={1.8} />
        </Svg>
      );

    // ── Tab glyphs. Each says what its tab is about rather than being decorative:
    //    a target for the round as a whole, a ball flight for driving, the 3×3
    //    matrix for approach, a scorecard's ruled columns for scoring, a list for
    //    round history.
    case 'target':
      return (
        <Stroke size={size} color={color}>
          <Circle cx={12} cy={12} r={9} />
          <Circle cx={12} cy={12} r={3.4} />
        </Stroke>
      );

    case 'drive':
      return (
        <Stroke size={size} color={color}>
          <Path d="M4 19 L14 5" />
          <Path d="M14 5 l5 2 -4 2.6 z" fill={color} />
        </Stroke>
      );

    case 'grid':
      return (
        <Stroke size={size} color={color}>
          <Rect x={4} y={4} width={16} height={16} rx={2} />
          <Path d="M9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16" />
        </Stroke>
      );

    case 'scorecard':
      return (
        <Stroke size={size} color={color}>
          <Path d="M9 4 7 20M17 4l-2 16M4 9h16M4 15h16" />
        </Stroke>
      );

    case 'list':
      return (
        <Stroke size={size} color={color}>
          <Path d="M5 6h14M5 12h14M5 18h14" />
        </Stroke>
      );

    // The locate crosshair every map app uses for "take me back".
    case 'recentre':
      return (
        <Stroke size={size} color={color}>
          <Circle cx={12} cy={12} r={6.5} />
          <Circle cx={12} cy={12} r={2} fill={color} />
          <Path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" />
        </Stroke>
      );

    // A green as a yardage book draws one: an uneven outline with contour lines across it.
    // Lopsided on purpose, since anything rounder reads as a target.
    case 'green':
      return (
        <Stroke size={size} color={color}>
          <Path d="M2.6 13.4C2.4 8.8 5.8 6 9.6 6.8C12.4 7.4 13.6 6.2 15.8 5.2C19.2 3.7 21.9 6.9 21.4 11C20.7 16.2 16.2 19.6 11.8 18.8C9.4 18.4 8.6 19 6.6 18.7C4 18.3 2.7 16.2 2.6 13.4Z" />
          <Path d="M2.9 11.4C7 9.6 9 13.6 13 12C16.4 10.6 18 8.4 21.4 9.4" strokeWidth={1.4} />
          <Path d="M4.4 17.2C8 14.4 11 17.4 14.6 15.6C17 14.4 18.4 13 20.6 13.6" strokeWidth={1.4} />
        </Stroke>
      );

    // Two golfers, one a step behind the other — a playing partner, not a crowd.
    case 'friends':
      return (
        <Stroke size={size} color={color}>
          <Circle cx={9} cy={8} r={3.2} />
          <Path d="M3 20c0-3.6 2.7-6 6-6s6 2.4 6 6" />
          <Path d="M15.5 4.9a3.2 3.2 0 0 1 0 6.2M17.5 14.3c2 .8 3.5 2.8 3.5 5.7" />
        </Stroke>
      );
  }
}

/** Shared frame for the stroked line icons — one place for the weight and the caps. */
function Stroke({
  size,
  color,
  children,
}: {
  size: number;
  color: string;
  children: ReactNode;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <G stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
        {children}
      </G>
    </Svg>
  );
}
