import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ShotInput } from '../../../round/shotDefaults';
import { spacing } from '../../../theme';
import type { ApproachResult, ApproachShot, Club } from '../../../types/domain';
import { ClubPicker } from '../ClubPicker';
import { Disclosure } from '../Disclosure';
import { Matrix3x3 } from '../Matrix3x3';
import { ProximityField } from '../ProximityField';
import { Stepper } from '../Stepper';
import { ToggleChip } from '../ToggleChip';

export type ApproachShotInputWithPurpose = Extract<ShotInput, { purpose: 'ATTACK_GREEN' }>;

type ApproachPanelProps = {
  bag: Club[];
  shot: ApproachShot | null;
  /** Inherited from the hole's tee shot (§3.3 B) — overridable in "Add detail". */
  defaultGirOpportunity: boolean;
  onCommit: (input: ApproachShotInputWithPurpose) => void;
};

/**
 * Two taps commits: club, then a matrix cell (§7). There is deliberately no default
 * club here — an approach club is the whole point of the by-club breakdown, and a
 * wrong guess would be recorded silently as fact.
 */
export function ApproachPanel({ bag, shot, defaultGirOpportunity, onCommit }: ApproachPanelProps) {
  const [club, setClub] = useState<Club | null>(shot?.club ?? null);
  const [result, setResult] = useState<ApproachResult | null>(shot?.approachResult ?? null);
  const [proximityFeet, setProximityFeet] = useState<number | null>(shot?.proximityFeet ?? null);
  const [decisionError, setDecisionError] = useState(shot?.decisionError ?? false);
  const [executionError, setExecutionError] = useState(shot?.executionError ?? false);
  const [draftPenalty, setDraftPenalty] = useState(shot?.penaltyStrokes ?? 0);

  // `gir_opportunity` and the penalty are also editable from <ShotFlagsBar>. While
  // editing, the stored shot wins — otherwise a chip toggled up there would be
  // silently reverted by the next tap down here.
  const girOpportunity = shot?.girOpportunity ?? defaultGirOpportunity;
  const penaltyStrokes = shot ? shot.penaltyStrokes : draftPenalty;

  function commit(next: Partial<ApproachShotInputWithPurpose> & { club?: Club | null; approachResult?: ApproachResult | null }) {
    const nextClub = next.club !== undefined ? next.club : club;
    const nextResult = next.approachResult !== undefined ? next.approachResult : result;
    if (!nextClub || !nextResult) return;

    onCommit({
      purpose: 'ATTACK_GREEN',
      club: nextClub,
      approachResult: nextResult,
      girOpportunity: next.girOpportunity ?? girOpportunity,
      proximityFeet: next.proximityFeet !== undefined ? next.proximityFeet : proximityFeet,
      decisionError: next.decisionError ?? decisionError,
      executionError: next.executionError ?? executionError,
      penaltyStrokes: next.penaltyStrokes ?? penaltyStrokes,
    });
  }

  const detailCount = [
    proximityFeet !== null ? 'proximity' : null,
    decisionError ? 'decision' : null,
    executionError ? 'execution' : null,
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

        <View style={styles.chips}>
          <ToggleChip
            label="Decision error"
            value={decisionError}
            invertTone
            onChange={(next) => {
              setDecisionError(next);
              commit({ decisionError: next });
            }}
          />
          <ToggleChip
            label="Execution error"
            value={executionError}
            invertTone
            onChange={(next) => {
              setExecutionError(next);
              commit({ executionError: next });
            }}
          />
        </View>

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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
