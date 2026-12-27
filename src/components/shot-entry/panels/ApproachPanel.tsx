import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useMissQuestionSetting } from '../../../hooks/useMissQuestionSetting';
import type { ShotInput } from '../../../round/shotDefaults';
import { spacing } from '../../../theme';
import type { ApproachResult, ApproachShot, Club } from '../../../types/domain';
import { ClubPicker } from '../ClubPicker';
import { Disclosure } from '../Disclosure';
import { ErrorChips } from '../ErrorChips';
import { Matrix3x3 } from '../Matrix3x3';
import { ProximityField } from '../ProximityField';
import { Stepper } from '../Stepper';

export type ApproachShotInputWithPurpose = Extract<ShotInput, { purpose: 'ATTACK_GREEN' }>;

type ApproachPanelProps = {
  bag: Club[];
  shot: ApproachShot | null;
  onCommit: (input: ApproachShotInputWithPurpose) => void;
};

/**
 * Two taps commits: club, then a matrix cell (§7). There is deliberately no default
 * club here — an approach club is the whole point of the by-club breakdown, and a
 * wrong guess would be recorded silently as fact.
 */
export function ApproachPanel({ bag, shot, onCommit }: ApproachPanelProps) {
  const [club, setClub] = useState<Club | null>(shot?.club ?? null);
  const [result, setResult] = useState<ApproachResult | null>(shot?.approachResult ?? null);
  const [proximityFeet, setProximityFeet] = useState<number | null>(shot?.proximityFeet ?? null);
  const [errors, setErrors] = useState({
    decisionError: shot?.decisionError ?? false,
    executionError: shot?.executionError ?? false,
  });
  const [missQuestionOn] = useMissQuestionSetting();
  const [draftPenalty, setDraftPenalty] = useState(shot?.penaltyStrokes ?? 0);

  // The penalty is also editable from <ShotFlagsBar>. While editing, the stored shot
  // wins — otherwise a chip toggled up there would be silently reverted by the next
  // tap down here.
  const penaltyStrokes = shot ? shot.penaltyStrokes : draftPenalty;

  function commit(next: Partial<ApproachShotInputWithPurpose> & { club?: Club | null; approachResult?: ApproachResult | null }) {
    const nextClub = next.club !== undefined ? next.club : club;
    const nextResult = next.approachResult !== undefined ? next.approachResult : result;
    if (!nextClub || !nextResult) return;

    onCommit({
      purpose: 'ATTACK_GREEN',
      club: nextClub,
      approachResult: nextResult,
      proximityFeet: next.proximityFeet !== undefined ? next.proximityFeet : proximityFeet,
      decisionError: next.decisionError ?? errors.decisionError,
      executionError: next.executionError ?? errors.executionError,
      penaltyStrokes: next.penaltyStrokes ?? penaltyStrokes,
    });
  }

  const detailCount = [
    proximityFeet !== null ? 'proximity' : null,
    !missQuestionOn && errors.decisionError ? 'decision' : null,
    !missQuestionOn && errors.executionError ? 'execution' : null,
    penaltyStrokes > 0 ? 'penalty' : null,
  ].filter(Boolean);

  return (
    <View style={styles.wrap}>
      <ClubPicker
        clubs={bag}
        value={club}
        onChange={(next) => {
          setClub(next);
          commit({ club: next });
        }}
      />

      <Matrix3x3
        value={result}
        disabled={!club}
        onChange={(next) => {
          setResult(next);
          commit({ approachResult: next });
        }}
      />

      <Disclosure badge={detailCount.length > 0 ? detailCount.join(', ') : null}>
        <ProximityField
          value={proximityFeet}
          onChange={(next) => {
            setProximityFeet(next);
            commit({ proximityFeet: next });
          }}
        />

        {missQuestionOn ? null : (
          <ErrorChips
            errors={errors}
            onChange={(next) => {
              setErrors((current) => ({ ...current, ...next }));
              commit(next);
            }}
          />
        )}

        <Stepper
          label="Penalty strokes"
          value={penaltyStrokes}
          max={3}
          format={(v) => (v === 0 ? 'None' : `+${v}`)}
          onChange={(next) => {
            setDraftPenalty(next);
            commit({ penaltyStrokes: next });
          }}
        />
      </Disclosure>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
});
