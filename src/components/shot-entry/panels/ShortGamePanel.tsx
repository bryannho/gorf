import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ShotInput } from '../../../round/shotDefaults';
import { spacing } from '../../../theme';
import {
  SHORT_GAME_TYPES,
  SHORT_GAME_TYPE_LABELS,
  type Club,
  type ShortGameShot,
  type ShortGameType,
} from '../../../types/domain';
import { ClubPicker } from '../ClubPicker';
import { shortGameClubOrder } from '../clubOrder';
import { Disclosure } from '../Disclosure';
import { OptionRow, type Option } from '../OptionRow';
import { ProximityField } from '../ProximityField';
import { Stepper } from '../Stepper';
import { ToggleChip } from '../ToggleChip';

export type ShortGameShotInputWithPurpose = Extract<ShotInput, { purpose: 'SHORT_GAME' }>;

type ShortGamePanelProps = {
  bag: Club[];
  shot: ShortGameShot | null;
  onCommit: (input: ShortGameShotInputWithPurpose) => void;
};

const TYPE_OPTIONS: Option<ShortGameType>[] = SHORT_GAME_TYPES.map((value) => ({
  value,
  label: SHORT_GAME_TYPE_LABELS[value],
}));

/**
 * Type + club commits. Up & Down is *derived* from the shot sequence in SQL (§7.1),
 * never entered here — which is why this panel has no "did you get up and down?" row.
 *
 * The club row runs in reverse bag order here, and only here: the wedges you use for
 * nearly every shot in this panel are the last chips in the canonical order, and
 * scrolling to reach them cost a tap the §5 budget doesn't have.
 */
export function ShortGamePanel({ bag, shot, onCommit }: ShortGamePanelProps) {
  const [club, setClub] = useState<Club | null>(shot?.club ?? null);
  const [shortGameType, setShortGameType] = useState<ShortGameType | null>(shot?.shortGameType ?? null);
  const [proximityFeet, setProximityFeet] = useState<number | null>(shot?.proximityFeet ?? null);
  const [decisionError, setDecisionError] = useState(shot?.decisionError ?? false);
  const [executionError, setExecutionError] = useState(shot?.executionError ?? false);
  const [draftPenalty, setDraftPenalty] = useState(shot?.penaltyStrokes ?? 0);
  const clubs = useMemo(() => shortGameClubOrder(bag), [bag]);

  // The penalty is also a chip on <ShotFlagsBar>. While editing, the stored shot is
  // the truth — otherwise toggling it up there would be undone by the next tap here.
  const penaltyStrokes = shot ? shot.penaltyStrokes : draftPenalty;

  function commit(
    next: Partial<ShortGameShotInputWithPurpose> & {
      club?: Club | null;
      shortGameType?: ShortGameType | null;
    },
  ) {
    const nextClub = next.club !== undefined ? next.club : club;
    const nextType = next.shortGameType !== undefined ? next.shortGameType : shortGameType;
    if (!nextClub || !nextType) return;

    onCommit({
      purpose: 'SHORT_GAME',
      club: nextClub,
      shortGameType: nextType,
      proximityFeet: next.proximityFeet !== undefined ? next.proximityFeet : proximityFeet,
      decisionError: next.decisionError ?? decisionError,
      executionError: next.executionError ?? executionError,
      penaltyStrokes: next.penaltyStrokes ?? penaltyStrokes,
    });
  }

  const details = [
    proximityFeet !== null ? 'proximity' : null,
    decisionError ? 'decision' : null,
    executionError ? 'execution' : null,
    penaltyStrokes > 0 ? 'penalty' : null,
  ].filter(Boolean);

  return (
    <View style={styles.wrap}>
      <OptionRow
        label="Type"
        options={TYPE_OPTIONS}
        value={shortGameType}
        onChange={(next) => {
          setShortGameType(next);
          commit({ shortGameType: next });
        }}
      />

      <ClubPicker
        clubs={clubs}
        value={club}
        onChange={(next) => {
          setClub(next);
          commit({ club: next });
        }}
      />

      <Disclosure badge={details.length > 0 ? details.join(', ') : null}>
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
