import Svg, { Circle, Path } from 'react-native-svg';

import { colors } from '../theme';

export type IconName = 'gear';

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
  }
}
