import { StyleSheet, Text, View } from 'react-native';

import { colors, radii, spacing, typography } from '../../theme';
import type { Shot } from '../../types/domain';
import { ToggleChip } from './ToggleChip';
import { shotClubLabel } from '../../round/shotDescription';

type ShotFlagsBarProps = {
  /** The shot whose inferred flags are on show — the one just added, or the one being edited. */
  shot: Shot | null;
  onChange: (shot: Shot) => void;
  /** Label prefix: "Shot 1" when adding, "Editing shot 1" when editing. */
  editing?: boolean;
};

/**
 * The inferred values, made visible (§6.2). Everything here was calculated rather
 * than tapped — `fairway`, `playable`, `gir_opportunity`, and the penalty a disaster
 * volunteered. Showing them costs a strip of screen and buys the golfer the ability
 * to disagree, which is the difference between smart defaults and guessed data.
 */
export function ShotFlagsBar({ shot, onChange, editing = false }: ShotFlagsBarProps) {
  if (!shot) return null;

  const penalty = shot.penaltyStrokes > 0;

  return (
    <View style={[styles.bar, editing && styles.barEditing]}>
      <Text style={styles.caption} numberOfLines={1}>
        {editing ? 'Editing shot' : 'Shot'} {shot.shotNumber} · {shotClubLabel(shot)}
      </Text>

      <View style={styles.chips}>
        {shot.purpose === 'TEE' ? (
          <>
            <ToggleChip
              label="Fairway"
              value={shot.fairway}
              onChange={(fairway) => onChange({ ...shot, fairway })}
            />
            <ToggleChip
              label="Playable"
              value={shot.playable}
              onChange={(playable) => onChange({ ...shot, playable })}
            />
            <ToggleChip
              label="GIR opp"
              value={shot.girOpportunity}
              onChange={(girOpportunity) => onChange({ ...shot, girOpportunity })}
            />
          </>
        ) : null}

        {shot.purpose === 'ATTACK_GREEN' ? (
          <ToggleChip
            label="GIR opp"
            value={shot.girOpportunity}
            onChange={(girOpportunity) => onChange({ ...shot, girOpportunity })}
          />
        ) : null}

        <ToggleChip
          label={penalty ? `Penalty +${shot.penaltyStrokes}` : 'Penalty'}
          value={penalty}
          invertTone
          onChange={(next) => onChange({ ...shot, penaltyStrokes: next ? 1 : 0 })}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceAlt,
  },
  barEditing: { backgroundColor: colors.primaryLight },
  caption: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
