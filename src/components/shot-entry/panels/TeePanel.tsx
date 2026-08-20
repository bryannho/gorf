import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  defaultClubForPurpose,
  inferDriveOutcome,
  type ShotInput,
} from '../../../round/shotDefaults';
import { colors, spacing, typography } from '../../../theme';
import {
  DRIVE_DIRECTIONS,
  DRIVE_DIRECTION_LABELS,
  DRIVE_QUALITIES,
  DRIVE_QUALITY_LABELS,
  type Club,
  type DriveDirection,
  type DriveQuality,
  type TeeShot,
} from '../../../types/domain';
import { ClubPicker } from '../ClubPicker';
import { Disclosure } from '../Disclosure';
import { OptionRow, type Option, type OptionTone } from '../OptionRow';
import { Stepper } from '../Stepper';

export type TeeShotInputWithPurpose = Extract<ShotInput, { purpose: 'TEE' }>;

type TeePanelProps = {
  bag: Club[];
  par: number;
  /** Non-null when reopening an existing shot to edit it (§6.3). */
  shot: TeeShot | null;
  onCommit: (input: TeeShotInputWithPurpose) => void;
};

const DIRECTION_OPTIONS: Option<DriveDirection>[] = DRIVE_DIRECTIONS.map((value) => ({
  value,
  label: DRIVE_DIRECTION_LABELS[value],
}));

const QUALITY_TONES: Record<DriveQuality, OptionTone> = {
  GOOD: 'good',
  NEUTRAL: 'neutral',
  BAD: 'bad',
  DISASTER: 'disaster',
};

const QUALITY_OPTIONS: Option<DriveQuality>[] = DRIVE_QUALITIES.map((value) => ({
  value,
  label: DRIVE_QUALITY_LABELS[value],
  tone: QUALITY_TONES[value],
}));

/**
 * Two taps commits: direction, then quality (the driver is already selected).
 * `fairway` / `playable` / `gir_opportunity` are inferred on commit and shown as
 * overridable chips outside the panel — see `<ShotFlagsBar>` (§6.2).
 *
 * The parent remounts this panel with a fresh `key` after each commit, so there is
 * no reset effect to get wrong.
 */
export function TeePanel({ bag, par, shot, onCommit }: TeePanelProps) {
  // Derived, not frozen in a useState initializer: the bag arrives asynchronously
  // (server, or the AsyncStorage cache), so at first mount it is usually still empty
  // and the Driver default would resolve to null and stay null forever. A club the
  // golfer actually picked wins; otherwise the default re-resolves as the bag loads.
  const [pickedClub, setPickedClub] = useState<Club | null>(shot?.club ?? null);
  const club = pickedClub ?? defaultClubForPurpose('TEE', bag, par);
  const [direction, setDirection] = useState<DriveDirection | null>(shot?.driveDirection ?? null);
  const [quality, setQuality] = useState<DriveQuality | null>(shot?.driveQuality ?? null);
  const [draftPenalty, setDraftPenalty] = useState(shot?.penaltyStrokes ?? 0);

  // The penalty is also a chip on <ShotFlagsBar>. While editing, the stored shot is
  // the truth — otherwise toggling it up there would be undone by the next tap here.
  const penaltyStrokes = shot ? shot.penaltyStrokes : draftPenalty;

  /**
   * `reinfer` is false when only the club changed while editing: re-running the
   * table would silently throw away a correction the golfer made by hand.
   */
  function commit(
    next: {
      club: Club | null;
      direction: DriveDirection | null;
      quality: DriveQuality | null;
      penaltyStrokes: number;
    },
    reinfer: boolean,
  ) {
    if (!next.club || !next.direction || !next.quality) return;

    const overrides =
      !reinfer && shot
        ? { fairway: shot.fairway, playable: shot.playable, girOpportunity: shot.girOpportunity }
        : {};

    onCommit({
      purpose: 'TEE',
      club: next.club,
      driveDirection: next.direction,
      driveQuality: next.quality,
      penaltyStrokes: next.penaltyStrokes,
      ...overrides,
    });
  }

  const preview = direction && quality ? inferDriveOutcome(direction, quality) : null;

  return (
    <View style={styles.wrap}>
      <ClubPicker
        clubs={bag}
        value={club}
        onChange={(next) => {
          setPickedClub(next);
          commit({ club: next, direction, quality, penaltyStrokes }, false);
        }}
      />

      <OptionRow
        label="Direction"
        options={DIRECTION_OPTIONS}
        value={direction}
        onChange={(next) => {
          setDirection(next);
          commit({ club, direction: next, quality, penaltyStrokes }, true);
        }}
      />

      <OptionRow
        label="Quality"
        options={QUALITY_OPTIONS}
        value={quality}
        onChange={(next) => {
          setQuality(next);
          const suggested = direction ? inferDriveOutcome(direction, next) : null;
          // A disaster volunteers the penalty stroke rather than making the golfer
          // find it — still only a suggestion, and still visible in the stepper below.
          const nextPenalty =
            suggested?.suggestPenalty && penaltyStrokes === 0 ? 1 : penaltyStrokes;
          setDraftPenalty(nextPenalty);
          commit({ club, direction, quality: next, penaltyStrokes: nextPenalty }, true);
        }}
      />

      {preview?.suggestPenalty ? (
        <Text style={styles.penaltyNote}>
          Disaster — a penalty stroke was added. Clear it below if the ball was findable.
        </Text>
      ) : null}

      <Disclosure badge={penaltyStrokes > 0 ? `${penaltyStrokes} penalty` : null}>
        <Stepper
          label="Penalty strokes"
          value={penaltyStrokes}
          max={3}
          format={(v) => (v === 0 ? 'None' : `+${v}`)}
          onChange={(next) => {
            setDraftPenalty(next);
            commit({ club, direction, quality, penaltyStrokes: next }, false);
          }}
        />
      </Disclosure>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  penaltyNote: { ...typography.caption, color: colors.disaster },
});
