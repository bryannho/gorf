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
  | 'flag'
  | 'friends'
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
    //    round history, a flag for playing one.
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

    // A pin in its hole: go and play.
    case 'flag':
      return (
        <Stroke size={size} color={color}>
          <Path d="M9 20V3" />
          <Path d="M9 3.5 L18 7 L9 10.5 z" fill={color} />
          <Path d="M4.5 20h11" />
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
