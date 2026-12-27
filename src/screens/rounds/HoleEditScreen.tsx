import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchRoundDetail, saveRoundHoleShots, type RoundDetailHole } from '../../api/rounds';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorText } from '../../components/ErrorText';
import { EyebrowRule } from '../../components/EyebrowRule';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { MissReasonChoices, QuickScorePanel, tapFeedback } from '../../components/shot-entry';
import { useMissQuestionSetting } from '../../hooks/useMissQuestionSetting';
import { useStatsInvalidation } from '../../hooks/useStatsInvalidation';
import { describeError } from '../../lib/errors';
import type { RoundsStackParamList } from '../../navigation/types';
import { colors, hitSize, radii, spacing, typography } from '../../theme';
import { HOLE_TRACKING_MODES, type HoleTracking, type MissReason } from '../../types/domain';

type Props = NativeStackScreenProps<RoundsStackParamList, 'HoleEdit'>;

const MODE_LABELS: Record<HoleTracking, string> = {
  FULL: 'Shots',
  QUICK: 'Quick score',
  SKIPPED: 'Skipped',
};

const MODE_BLURBS: Record<HoleTracking, string> = {
  FULL: 'Counts in every stat.',
  QUICK: 'Score and putts only. Not in shot stats.',
  SKIPPED: 'Not played. Not in any stat.',
};

/**
 * How a finished hole was tracked, and what a quick-scored one reads (phase 10 §1.3,
 * §1.4). The hole you played with your phone in your bag, fleshed out afterwards —
 * or the reverse, a hole whose shots you never trusted, collapsed to a score.
 *
 * Everything here is one `sync_round_hole()` call, so the score trigger stays the
 * only writer of `score`/`putts` (§3.3 F), and the analytics views pick the change
 * up on the next read because nothing is cached (§16).
 */
export function HoleEditScreen({ navigation, route }: Props) {
  const { roundId, holeNumber } = route.params;

  const [hole, setHole] = useState<RoundDetailHole | null>(null);
  const [mode, setMode] = useState<HoleTracking>('FULL');
  const [quickScore, setQuickScore] = useState<number | null>(null);
  const [quickPutts, setQuickPutts] = useState<number | null>(null);
  const [missReason, setMissReason] = useState<MissReason | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalidate = useStatsInvalidation();
  const [missQuestionOn] = useMissQuestionSetting();

  useEffect(() => {
    let cancelled = false;
    fetchRoundDetail(roundId)
      .then((detail) => {
        if (cancelled || !detail) return;
        const found = detail.holes.find((h) => h.holeNumber === holeNumber) ?? null;
        setHole(found);
        if (!found) return;
        setMode(found.trackingMode);
        // A quick hole opens on what it already reads; a tracked hole collapsing to
        // quick opens on its computed score, so the scorecard doesn't move.
        setQuickScore(found.score);
        setQuickPutts(found.putts);
        setMissReason(found.missReason);
      })
      .catch((e: unknown) => !cancelled && setError(describeError(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [roundId, holeNumber]);

  function chooseMode(next: HoleTracking) {
    if (!hole || next === mode) return;
    tapFeedback();

    const shotCount = hole.shots.length;
    const losesShots = hole.trackingMode === 'FULL' && shotCount > 0 && next !== 'FULL';

    if (losesShots) {
      Alert.alert(
        `Discard ${shotCount} shot${shotCount === 1 ? '' : 's'}?`,
        next === 'QUICK'
          ? 'The shot detail for this hole goes; the score stays as you set it here.'
          : 'The shot detail and the score for this hole both go.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              setMode(next);
              setDirty(true);
            },
          },
        ],
      );
      return;
    }

    setMode(next);
    setDirty(true);
  }

  async function onSave() {
    if (!hole || saving) return;
    setSaving(true);
    setError(null);
    try {
      await saveRoundHoleShots(roundId, {
        holeNumber,
        trackingMode: mode,
        // Only a hole staying on FULL keeps its shots; the RPC drops them for the
        // other two modes anyway, and sending them would be a lie about intent.
        shots: mode === 'FULL' ? hole.shots : [],
        quickScore: mode === 'QUICK' ? quickScore : null,
        quickPutts: mode === 'QUICK' ? quickPutts : null,
        missReason: mode === 'FULL' ? missReason : null,
      });
      invalidate();
      navigation.goBack();
    } catch (e) {
      setError(describeError(e));
      setSaving(false);
    }
  }

  if (loading) return <LoadingView label="Loading hole" />;

  if (!hole) {
    return (
      <Screen>
        <ErrorText message={error ?? 'That hole is no longer part of this round.'} />
        <View style={styles.spacer} />
        <Button title="Back" onPress={() => navigation.goBack()} variant="secondary" fullWidth />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Card style={styles.header}>
        <Text style={styles.holeLabel}>
          Hole {hole.holeNumber} · Par {hole.par}
          {hole.yardage !== null ? ` · ${hole.yardage}Y` : ''}
        </Text>
        <Text style={styles.current}>
          {hole.shots.length > 0
            ? `${hole.shots.length} shot${hole.shots.length === 1 ? '' : 's'} recorded`
            : hole.score !== null
              ? `Scored ${hole.score}, no shot detail`
              : 'Nothing recorded'}
        </Text>
      </Card>

      <View style={styles.spacer} />
      <EyebrowRule title="How this hole is tracked" />
      <View style={styles.modes}>
        {HOLE_TRACKING_MODES.map((option) => {
          const selected = option === mode;
          return (
            <Pressable
              key={option}
              onPress={() => chooseMode(option)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={MODE_LABELS[option]}
              style={({ pressed }) => [
                styles.modeChip,
                selected && styles.modeChipOn,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.modeText, selected && styles.modeTextOn]}>
                {MODE_LABELS[option]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.blurb}>{MODE_BLURBS[mode]}</Text>

      {mode === 'QUICK' ? (
        <>
          <View style={styles.spacer} />
          <QuickScorePanel
            par={hole.par}
            score={quickScore}
            putts={quickPutts}
            onChange={(score, putts) => {
              setQuickScore(score);
              setQuickPutts(putts);
              setDirty(true);
            }}
          />
        </>
      ) : null}

      {missQuestionOn && mode === 'FULL' && hole.shots.length > 0 && hole.score !== null && hole.score > hole.par ? (
        <>
          <View style={styles.spacer} />
          <EyebrowRule title="What cost you" />
          <View style={styles.reasons}>
            <MissReasonChoices
              value={missReason}
              // Tapping the answer again takes it back: blank is an answer's absence, not one.
              onChange={(next) => {
                tapFeedback();
                setMissReason((current) => (current === next ? null : next));
                setDirty(true);
              }}
            />
          </View>
        </>
      ) : null}

      {mode === 'FULL' && hole.shots.length === 0 ? (
        <>
          <View style={styles.spacer} />
          <Text style={styles.blurb}>
            Save, then add shots from the round.
          </Text>
        </>
      ) : null}

      <View style={styles.spacer} />
      <ErrorText message={error} />
      <Button
        title={dirty ? 'Save changes' : 'Saved'}
        onPress={onSave}
        disabled={!dirty || saving}
        loading={saving}
        variant="dark"
        fullWidth
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs },
  holeLabel: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  current: { ...typography.subheading, color: colors.text },
  spacer: { height: spacing.lg },
  modes: { flexDirection: 'row', gap: spacing.xs, paddingTop: spacing.sm },
  reasons: { paddingTop: spacing.sm },
  modeChip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: hitSize.min,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceAlt,
  },
  modeChipOn: { backgroundColor: colors.text },
  modeText: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  modeTextOn: { color: colors.textInverse },
  pressed: { opacity: 0.7 },
  blurb: { ...typography.caption, color: colors.textMuted, paddingTop: spacing.sm },
});
