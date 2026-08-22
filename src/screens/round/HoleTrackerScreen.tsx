import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { NoConnectionBanner } from '../../components/NoConnectionBanner';
import { Screen } from '../../components/Screen';
import { EntryPanel } from '../../components/shot-entry/EntryPanel';
import { PurposeSwitcher } from '../../components/shot-entry/PurposeSwitcher';
import { QuickScorePanel } from '../../components/shot-entry/QuickScorePanel';
import { ShotFlagsBar } from '../../components/shot-entry/ShotFlagsBar';
import { ShotList } from '../../components/shot-entry/ShotList';
import { commitFeedback, tapFeedback, warnFeedback } from '../../components/shot-entry/feedback';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useClubBag } from '../../hooks/useClubBag';
import { useNetwork } from '../../hooks/useNetwork';
import { describeError } from '../../lib/errors';
import type { RoundStackParamList } from '../../navigation/types';
import {
  convertibleNine,
  formatToPar,
  holePutts,
  holeScore,
  roundTotals,
  unplayedHoleNumbers,
} from '../../round/scoring';
import {
  createShot,
  defaultGirOpportunity,
  defaultPurposeForNextShot,
  type ShotInput,
} from '../../round/shotDefaults';
import { colors, hitSize, radii, sizes, spacing, typography } from '../../theme';
import { CLUBS, type Club, type Nine, type Shot, type ShotPurpose } from '../../types/domain';

type Props = NativeStackScreenProps<RoundStackParamList, 'HoleTracker'>;

/**
 * The core loop (§6.1). Everything above the footer is one hole:
 *
 *   ‹ 7 ›  Par 4 · 412y · HCP 3          +2
 *   1  Dr   Right · Good · Playable
 *   2  7i   Short-Right · 42ft
 *   [ entry panel ]
 *   ⟲ Undo                    Next hole →
 *
 * Local state is authoritative the whole time — every tap lands in the reducer and
 * AsyncStorage first, and the sync worker catches up whenever there's signal (§5).
 */
export function HoleTrackerScreen({ navigation }: Props) {
  const { round, dispatch, failedHoles, finish, discard, retryFailedSyncs } = useActiveRound();
  const { isOnline } = useNetwork();
  const { clubs, loading: bagLoading } = useClubBag();

  const [editingShotId, setEditingShotId] = useState<string | null>(null);
  const [purposeOverride, setPurposeOverride] = useState<ShotPurpose | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);

  // The bag comes from the server, and a round can outlast the signal (§5.3). If it
  // never arrived, show every club rather than letting an empty picker block entry.
  const bag = useMemo<Club[]>(
    () => (clubs.length > 0 ? clubs.map((c) => c.club) : bagLoading ? [] : [...CLUBS]),
    [clubs, bagLoading],
  );
  const holeNumbers = useMemo(
    () => (round ? Object.keys(round.holes).map(Number).sort((a, b) => a - b) : []),
    [round],
  );

  const hole = round ? round.holes[round.currentHole] : undefined;
  const shots = useMemo(() => hole?.shots ?? [], [hole]);
  const editingShot = useMemo(
    () => shots.find((s) => s.id === editingShotId) ?? null,
    [shots, editingShotId],
  );

  const suggestedPurpose = hole ? defaultPurposeForNextShot(hole.par, shots) : 'TEE';
  const activePurpose: ShotPurpose =
    purposeOverride ?? editingShot?.purpose ?? suggestedPurpose;

  /** Which shot's inferred flags the bar shows: the one being edited, else the last one. */
  const flagsShot: Shot | null = editingShot ?? shots[shots.length - 1] ?? null;

  const goToHole = useCallback(
    (holeNumber: number) => {
      if (!round?.holes[holeNumber]) return;
      commitFeedback();
      setEditingShotId(null);
      setPurposeOverride(null);
      setFinishError(null);
      dispatch({ type: 'SET_CURRENT_HOLE', holeNumber });
    },
    [dispatch, round],
  );

  const onCommit = useCallback(
    (input: ShotInput) => {
      if (!hole) return;

      const shot = createShot(
        input,
        editingShot
          ? { id: editingShot.id, shotNumber: editingShot.shotNumber }
          : { shotNumber: shots.length + 1 },
      );

      if (editingShot) {
        dispatch({ type: 'UPDATE_SHOT', holeNumber: hole.holeNumber, shotId: editingShot.id, shot });
        return;
      }

      dispatch({ type: 'ADD_SHOT', holeNumber: hole.holeNumber, shot });
      setPurposeOverride(null);

      // A made putt ends the hole — take the golfer to the next tee rather than
      // making them find the button (§6.2).
      if (shot.purpose === 'PUTT' && shot.made) {
        const index = holeNumbers.indexOf(hole.holeNumber);
        const next = holeNumbers[index + 1];
        if (next !== undefined) goToHole(next);
      }
    },
    [dispatch, editingShot, hole, holeNumbers, shots.length, goToHole],
  );

  const onFlagsChange = useCallback(
    (shot: Shot) => {
      if (!hole) return;
      dispatch({ type: 'UPDATE_SHOT', holeNumber: hole.holeNumber, shotId: shot.id, shot });
    },
    [dispatch, hole],
  );

  const onDelete = useCallback(
    (shot: Shot) => {
      if (!hole) return;
      dispatch({ type: 'DELETE_SHOT', holeNumber: hole.holeNumber, shotId: shot.id });
      if (shot.id === editingShotId) setEditingShotId(null);
    },
    [dispatch, editingShotId, hole],
  );

  const onUndo = useCallback(() => {
    if (!hole || shots.length === 0) return;
    warnFeedback();
    setEditingShotId(null);
    setPurposeOverride(null);
    dispatch({ type: 'UNDO_SHOT', holeNumber: hole.holeNumber });
  }, [dispatch, hole, shots.length]);

  const onToggleQuick = useCallback(() => {
    if (!hole) return;
    tapFeedback();
    setEditingShotId(null);
    setPurposeOverride(null);
    dispatch({
      type: 'SET_TRACKING_MODE',
      holeNumber: hole.holeNumber,
      mode: hole.trackingMode === 'QUICK' ? 'FULL' : 'QUICK',
    });
  }, [dispatch, hole]);

  const runFinish = useCallback(
    (convertToNine?: Nine) => {
      setFinishing(true);
      setFinishError(null);
      finish({ convertToNine })
        .then((roundId) => {
          if (!roundId) {
            // §5.4 — nothing is lost; the holes stay local and retryable.
            setFinishError(
              'Some holes could not be saved yet. Your round is safe on this phone — reconnect and tap Finish again.',
            );
            setFinishing(false);
            return;
          }
          commitFeedback();
          navigation.replace('RoundSummary', { roundId });
        })
        .catch((e: unknown) => {
          setFinishError(describeError(e));
          setFinishing(false);
        });
    },
    [finish, navigation],
  );

  /**
   * Finishing with holes still blank asks what the round *was* (phase 10 §2.1).
   * Walking off after nine is normal golf, and the answer changes what every
   * subsequent screen says about this round — so it is the golfer's call, made
   * once, here, while they still remember.
   *
   * The 9-hole option only appears when the played holes genuinely are a nine.
   * Thirteen holes gets the skip option alone, because there is no honest way to
   * label it otherwise.
   */
  const onFinish = useCallback(() => {
    if (!round) return;

    const unplayed = unplayedHoleNumbers(round);
    if (unplayed.length === 0) {
      Alert.alert('Finish round?', 'Your scores are saved and the round is closed out.', [
        { text: 'Keep playing', style: 'cancel' },
        { text: 'Finish', style: 'default', onPress: () => runFinish() },
      ]);
      return;
    }

    const nine = convertibleNine(round);
    const skipLabel = `Finish · skip ${unplayed.length} hole${unplayed.length === 1 ? '' : 's'}`;

    Alert.alert(
      'Finish round?',
      nine
        ? `You have ${unplayed.length} hole${unplayed.length === 1 ? '' : 's'} left. Save this as a 9-hole round, or close it out with the rest skipped.`
        : `You have ${unplayed.length} hole${unplayed.length === 1 ? '' : 's'} left. They will be marked as skipped.`,
      [
        { text: 'Keep playing', style: 'cancel' },
        ...(nine
          ? [
              {
                text: `Finish as a ${nine === 'FRONT' ? 'front' : 'back'} 9`,
                style: 'default' as const,
                onPress: () => runFinish(nine),
              },
            ]
          : []),
        { text: skipLabel, style: 'default' as const, onPress: () => runFinish() },
      ],
    );
  }, [round, runFinish]);

  /** Back to the tabs without clearing local state — the Overview card resumes it (§5.4). */
  const exitToTabs = useCallback(() => {
    navigation.getParent()?.goBack();
  }, [navigation]);

  /**
   * Leaving and cancelling are different intentions, so this asks which one.
   * "Keep for later" is the safe default and the first option; discarding is
   * destructive, spelled out, and never the accidental outcome of tapping Leave.
   */
  const onLeave = useCallback(() => {
    Alert.alert('Leave this round?', 'You can come back to it from the Overview tab.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Keep for later', style: 'default', onPress: exitToTabs },
      {
        text: 'Discard round',
        style: 'destructive',
        onPress: () => {
          Alert.alert(
            'Discard this round?',
            'Every hole and shot you logged goes with it. This cannot be undone.',
            [
              { text: 'Keep it', style: 'cancel' },
              {
                text: 'Discard',
                style: 'destructive',
                onPress: () => {
                  void discard().then((serverDeleted) => {
                    exitToTabs();
                    if (!serverDeleted) {
                      // Truthful about what actually happened: the round is off this
                      // phone, but the server still has it until it can be reached.
                      Alert.alert(
                        'Removed from this phone',
                        "We couldn't reach the server, so the round is still listed under Rounds. Delete it there once you're back online.",
                      );
                    }
                  });
                },
              },
            ],
          );
        },
      },
    ]);
  }, [discard, exitToTabs]);

  if (!round || !hole) {
    // `finish()` clears local state the moment the server acknowledges, a beat before
    // the navigation lands — don't flash "no round" at someone who just shot 78.
    if (finishing) return <LoadingView label="Saving your round" />;
    return (
      <Screen>
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>No round in progress</Text>
          <Button title="Back" onPress={exitToTabs} variant="secondary" />
        </View>
      </Screen>
    );
  }

  // Only finished holes — the hole in play is not a score yet.
  const totals = roundTotals(round, { onlyComplete: true });
  const index = holeNumbers.indexOf(hole.holeNumber);
  const previousHole = holeNumbers[index - 1];
  const nextHole = holeNumbers[index + 1];
  const strokes = holeScore(hole);
  const putts = holePutts(hole);
  const quick = hole.trackingMode === 'QUICK';

  // Remounting on any of these resets the panel's draft state, which is why no panel
  // needs a reset effect.
  const panelKey = `${hole.holeNumber}:${activePurpose}:${editingShotId ?? `new-${shots.length}`}`;

  return (
    <Screen padded={false} safeTop>
      <View style={styles.topBar}>
        <Pressable onPress={onLeave} accessibilityRole="button" hitSlop={spacing.sm} style={styles.topAction}>
          <Text style={styles.topActionText}>‹ Leave</Text>
        </Pressable>
        <Text style={styles.course} numberOfLines={1}>
          {round.meta.courseName}
        </Text>
        <Pressable onPress={onFinish} accessibilityRole="button" hitSlop={spacing.sm} style={styles.topAction}>
          <Text style={[styles.topActionText, styles.topActionRight]}>
            {finishing ? 'Saving…' : 'Finish'}
          </Text>
        </Pressable>
      </View>

      <View style={styles.header}>
        <View style={styles.holeNav}>
          <Pressable
            onPress={() => previousHole !== undefined && goToHole(previousHole)}
            disabled={previousHole === undefined}
            accessibilityRole="button"
            accessibilityLabel="Previous hole"
            style={({ pressed }) => [
              styles.navButton,
              previousHole === undefined && styles.navDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.navText}>‹</Text>
          </Pressable>

          <Text style={styles.holeNumber}>{hole.holeNumber}</Text>

          <Pressable
            onPress={() => nextHole !== undefined && goToHole(nextHole)}
            disabled={nextHole === undefined}
            accessibilityRole="button"
            accessibilityLabel="Next hole"
            style={({ pressed }) => [
              styles.navButton,
              nextHole === undefined && styles.navDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.navText}>›</Text>
          </Pressable>
        </View>

        <View style={styles.holeMeta}>
          <Text style={styles.holeMetaText}>
            PAR {hole.par}
            {hole.yardage !== null ? ` · ${hole.yardage}Y` : ''}
            {hole.handicap !== null ? ` · HCP ${hole.handicap}` : ''}
          </Text>
          <Text style={styles.holeStrokes}>
            {strokes === null
              ? 'NO SCORE YET'
              : `${strokes} ${strokes === 1 ? 'STROKE' : 'STROKES'}${
                  putts !== null ? ` · ${putts} ${putts === 1 ? 'PUTT' : 'PUTTS'}` : ''
                }`}
          </Text>
        </View>

        <View style={styles.score}>
          {/* The running total wears the ramp as text — level is fairway, a bad day
              is sand — so a glance at the header reads the same language as the
              stats tabs. */}
          <Text style={[styles.scoreValue, { color: toParTint(totals.toPar) }]}>
            {formatToPar(totals.toPar)}
          </Text>
          <Text style={styles.scoreLabel}>
            {totals.holesScored > 0 ? `THRU ${totals.holesScored}` : 'THRU 0'}
          </Text>
        </View>
      </View>

      <View style={styles.bannerWrap}>
        <NoConnectionBanner
          isOnline={isOnline}
          failedHoleCount={failedHoles.length}
          onRetry={retryFailedSyncs}
        />
      </View>

      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        keyboardShouldPersistTaps="handled"
      >
        {quick ? null : (
          <ShotList
            shots={shots}
            editingShotId={editingShotId}
            onEdit={(shot) => {
              tapFeedback();
              // Tapping the open row closes it — the shot list doubles as the toggle.
              setPurposeOverride(null);
              setEditingShotId((current) => (current === shot.id ? null : shot.id));
            }}
            onDelete={onDelete}
          />
        )}

        {quick ? null : (
          <ShotFlagsBar shot={flagsShot} onChange={onFlagsChange} editing={editingShot !== null} />
        )}

        {editingShot ? (
          <View style={styles.editRow}>
            <Text style={styles.editText}>Editing shot {editingShot.shotNumber}</Text>
            <Button
              title="Done"
              onPress={() => {
                setEditingShotId(null);
                setPurposeOverride(null);
              }}
              variant="secondary"
              size="sm"
            />
          </View>
        ) : null}

        <View style={styles.modeRow}>
          <Pressable
            onPress={onToggleQuick}
            accessibilityRole="switch"
            accessibilityState={{ checked: quick }}
            accessibilityLabel="Quick score mode"
            style={({ pressed }) => [styles.modeChip, quick && styles.modeChipOn, pressed && styles.pressed]}
          >
            <Text style={[styles.modeText, quick && styles.modeTextOn]}>
              {quick ? '✓ Quick score' : 'Quick score'}
            </Text>
          </Pressable>
        </View>

        {quick ? (
          <QuickScorePanel
            par={hole.par}
            score={hole.quickScore}
            putts={hole.quickPutts}
            onChange={(score, putts_) =>
              dispatch({
                type: 'SET_QUICK_SCORE',
                holeNumber: hole.holeNumber,
                score,
                putts: putts_,
              })
            }
          />
        ) : (
          <>
            <PurposeSwitcher
              value={activePurpose}
              suggested={editingShot ? null : suggestedPurpose}
              onChange={setPurposeOverride}
            />
            <EntryPanel
              key={panelKey}
              purpose={activePurpose}
              bag={bag}
              par={hole.par}
              shot={editingShot}
              defaultGirOpportunity={defaultGirOpportunity(shots)}
              onCommit={onCommit}
            />
          </>
        )}

        <ErrorText message={finishError} />
      </ScrollView>

      <View style={styles.footer}>
        <Button
          title="⟲ Undo"
          onPress={onUndo}
          variant="ghost"
          disabled={quick || shots.length === 0}
        />
        {nextHole === undefined ? (
          <Button title="Finish round" onPress={onFinish} loading={finishing} variant="dark" />
        ) : (
          <Button title="Next hole →" onPress={() => goToHole(nextHole)} variant="dark" />
        )}
      </View>
    </Screen>
  );
}

/** The running to-par, in the ramp. Colour reinforces the number; it never replaces it. */
function toParTint(toPar: number | null): string {
  if (toPar === null) return colors.textMuted;
  if (toPar <= 0) return colors.good;
  if (toPar <= 4) return colors.neutralInk;
  if (toPar <= 10) return colors.badInk;
  return colors.disaster;
}

/**
 * Density stops here.
 *
 * The compression on the stats tabs is a reading optimisation, and this screen is
 * not read — it is tapped, one-handed, in sunlight, between shots. Every entry
 * control keeps `hitSize`: 44pt minimum, 48 on the panel chips. The empty space at
 * the bottom of the panel is deliberate thumb room, not slack to be reclaimed.
 * The tracker keeps its reach; it only changes its clothes.
 */
const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  emptyTitle: { ...typography.itemTitle, color: colors.text },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    // `Screen safeTop` already reserves the notch; this only needs to clear it.
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  topAction: { minWidth: hitSize.min, minHeight: hitSize.min, justifyContent: 'center' },
  topActionText: { ...typography.label, color: colors.text, textTransform: 'uppercase' },
  topActionRight: { textAlign: 'right' },
  course: { ...typography.count, color: colors.textMuted, flex: 1, textAlign: 'center' },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  holeNav: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  navButton: {
    width: hitSize.min,
    height: hitSize.min,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceAlt,
  },
  navDisabled: { opacity: 0.25 },
  navText: { ...typography.statValueSm, color: colors.textSecondary },
  holeNumber: {
    ...typography.hero,
    fontSize: 48,
    lineHeight: 50,
    color: colors.text,
    minWidth: hitSize.min,
    textAlign: 'center',
  },
  holeMeta: { flex: 1, gap: spacing.xxs },
  holeMetaText: { ...typography.label, color: colors.textMuted, textTransform: 'uppercase' },
  holeStrokes: { ...typography.count, color: colors.textMuted, textTransform: 'uppercase' },
  score: { alignItems: 'flex-end' },
  scoreValue: { ...typography.statValue, fontSize: 38, lineHeight: 40 },
  scoreLabel: { ...typography.count, color: colors.textMuted, textTransform: 'uppercase' },

  bannerWrap: { paddingHorizontal: spacing.lg },

  body: { flex: 1 },
  bodyContent: { padding: spacing.lg, gap: spacing.lg },

  editRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  editText: { ...typography.label, color: colors.text, textTransform: 'uppercase' },

  modeRow: { flexDirection: 'row' },
  modeChip: {
    minHeight: hitSize.min,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceAlt,
  },
  modeChipOn: { backgroundColor: colors.text },
  modeText: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  modeTextOn: { color: colors.textInverse },

  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: sizes.ruleWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.6 },
});
