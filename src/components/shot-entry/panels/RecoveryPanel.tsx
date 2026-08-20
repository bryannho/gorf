import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { ShotInput } from '../../../round/shotDefaults';
import { colors, spacing, typography } from '../../../theme';
import type { Club, RecoveryShot } from '../../../types/domain';
import { ClubPicker } from '../ClubPicker';
import { Disclosure } from '../Disclosure';
import { Stepper } from '../Stepper';

export type RecoveryShotInputWithPurpose = Extract<ShotInput, { purpose: 'RECOVERY' }>;

type RecoveryPanelProps = {
  bag: Club[];
  shot: RecoveryShot | null;
  onCommit: (input: RecoveryShotInputWithPurpose) => void;
};

/**
 * One tap: the club. Deliberately minimal (§6.2) — recovery shots exist to keep the
 * stroke count honest, not to be analyzed, so asking for more would cost taps and
 * buy nothing.
 */
export function RecoveryPanel({ bag, shot, onCommit }: RecoveryPanelProps) {
  const [club, setClub] = useState<Club | null>(shot?.club ?? null);
  const [draftPenalty, setDraftPenalty] = useState(shot?.penaltyStrokes ?? 0);

  // The penalty is also a chip on <ShotFlagsBar>. While editing, the stored shot is
  // the truth — otherwise toggling it up there would be undone by the next tap here.
  const penaltyStrokes = shot ? shot.penaltyStrokes : draftPenalty;

  function commit(next: { club: Club | null; penaltyStrokes: number }) {
    if (!next.club) return;
    onCommit({ purpose: 'RECOVERY', club: next.club, penaltyStrokes: next.penaltyStrokes });
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.blurb}>Punch-outs, lay-ups, escapes — anything not aimed at the green.</Text>

      <ClubPicker
        clubs={bag}
        value={club}
        onChange={(next) => {
          setClub(next);
          commit({ club: next, penaltyStrokes });
        }}
      />

      <Disclosure badge={penaltyStrokes > 0 ? `${penaltyStrokes} penalty` : null}>
        <Stepper
          label="Penalty strokes"
          value={penaltyStrokes}
          max={3}
          format={(v) => (v === 0 ? 'None' : `+${v}`)}
          onChange={(next) => {
            setDraftPenalty(next);
            commit({ club, penaltyStrokes: next });
          }}
        />
      </Disclosure>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  blurb: { ...typography.caption, color: colors.textMuted },
});
