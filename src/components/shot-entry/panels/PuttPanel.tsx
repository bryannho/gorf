import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ShotInput } from '../../../round/shotDefaults';
import { spacing } from '../../../theme';
import type { PuttBucket, PuttShot } from '../../../types/domain';
import { BucketPicker } from '../BucketPicker';
import { Disclosure } from '../Disclosure';
import { OptionRow, type Option } from '../OptionRow';
import { Stepper } from '../Stepper';

export type PuttShotInputWithPurpose = Extract<ShotInput, { purpose: 'PUTT' }>;

type PuttPanelProps = {
  shot: PuttShot | null;
  onCommit: (input: PuttShotInputWithPurpose) => void;
};

type Made = 'MADE' | 'MISSED';

const MADE_OPTIONS: Option<Made>[] = [
  { value: 'MADE', label: 'Made', tone: 'good' },
  { value: 'MISSED', label: 'Missed', tone: 'neutral' },
];

/**
 * Two taps: distance bucket, then made/missed. No club picker — a putt is a putt,
 * and no keyboard, ever (§1 decisions). A made putt closes the hole; the tracker
 * auto-advances on commit.
 */
export function PuttPanel({ shot, onCommit }: PuttPanelProps) {
  const [bucket, setBucket] = useState<PuttBucket | null>(shot?.puttBucket ?? null);
  const [made, setMade] = useState<Made | null>(shot ? (shot.made ? 'MADE' : 'MISSED') : null);
  const [draftPenalty, setDraftPenalty] = useState(shot?.penaltyStrokes ?? 0);

  // The penalty is also a chip on <ShotFlagsBar>. While editing, the stored shot is
  // the truth — otherwise toggling it up there would be undone by the next tap here.
  const penaltyStrokes = shot ? shot.penaltyStrokes : draftPenalty;

  function commit(next: { bucket: PuttBucket | null; made: Made | null; penaltyStrokes: number }) {
    if (!next.bucket || !next.made) return;
    onCommit({
      purpose: 'PUTT',
      puttBucket: next.bucket,
      made: next.made === 'MADE',
      penaltyStrokes: next.penaltyStrokes,
    });
  }

  return (
    <View style={styles.wrap}>
      <BucketPicker
        value={bucket}
        onChange={(next) => {
          setBucket(next);
          commit({ bucket: next, made, penaltyStrokes });
        }}
      />

      <OptionRow
        options={MADE_OPTIONS}
        value={made}
        onChange={(next) => {
          setMade(next);
          commit({ bucket, made: next, penaltyStrokes });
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
            commit({ bucket, made, penaltyStrokes: next });
          }}
        />
      </Disclosure>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
});
