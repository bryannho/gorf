import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
import { useFinishRound } from '../../hooks/useFinishRound';
import { useNetwork } from '../../hooks/useNetwork';
import type { RoundStackParamList } from '../../navigation/types';
import { formatToPar, holePutts, holeScore, roundTotals } from '../../round/scoring';
import {
  createShot,
  defaultGirOpportunity,
  defaultPurposeForNextShot,
  type ShotInput,
} from '../../round/shotDefaults';
import { colors, hitSize, radii, sizes, spacing, typography } from '../../theme';
import { CLUBS, type Club, type Shot, type ShotPurpose } from '../../types/domain';

type Props = NativeStackScreenProps<RoundStackParamList, 'HoleTracker'>;

/**
 * The core loop (§6.1). Everything above the footer is one hole:
 *
 *   ‹ 7 ›  Par 4 · 412y · HCP 3          +2
 *   1  Dr   Right · Good · Playable
 *   2  7i   Short-Right · 42ft
 *   [ entry panel ]
 *   ⟲ Undo      Scorecard      Next hole →
 *
 * Local state is authoritative the whole time — every tap lands in the reducer and
 * AsyncStorage first, and the sync worker catches up whenever there's signal (§5).
 */
export function HoleTrackerScreen({ navigation }: Props) {
  const { round, dispatch, failedHoles, discard, retryFailedSyncs } = useActiveRound();
  const { isOnline } = useNetwork();
  const insets = useSafeAreaInsets();
  const { clubs, loading: bagLoading } = useClubBag();

  const [editingShotId, setEditingShotId] = useState<string | null>(null);
  const [purposeOverride, setPurposeOverride] = useState<ShotPurpose | null>(null);

  const onFinished = useCallback(
    (roundId: string) => navigation.replace('RoundSummary', { roundId }),
    [navigation],
  );
  const { finishing, error: finishError, clearError, confirmFinish } = useFinishRound(onFinished);

  /**
   * The card can move the golfer to another hole while this screen sits mounted
   * underneath it, so the panel's per-hole state is dropped on the way back in —
   * otherwise a purpose overridden on hole 5 would still be selected on hole 7.
   */
  useFocusEffect(
    useCallback(() => {
      setEditingShotId(null);
      setPurposeOverride(null);
    }, []),
  );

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
      clearError();
      dispatch({ type: 'SET_CURRENT_HOLE', holeNumber });
    },
    [clearError, dispatch, round],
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
      // making them find the button (§6.2). On the last hole there is no next tee:
      // the round is over bar the paperwork, so the card comes up instead of the
      // golfer being left staring at a finished 18th.
      if (shot.purpose === 'PUTT' && shot.made) {
        const index = holeNumbers.indexOf(hole.holeNumber);
        const next = holeNumbers[index + 1];
        if (next !== undefined) {
          goToHole(next);
        } else {
          commitFeedback();
          navigation.navigate('RoundScorecard', { holedOut: true });
        }
      }
    },
    [dispatch, editingShot, hole, holeNumbers, navigation, shots.length, goToHole],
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
    <Screen padded={false} safeTop safeBottom={false}>
      <View style={styles.topBar}>
        <Pressable onPress={onLeave} accessibilityRole="button" hitSlop={spacing.sm} style={styles.topAction}>
          <Text style={styles.topActionText}>‹ Leave</Text>
        </Pressable>
        <Text style={styles.course} numberOfLines={1}>
          {round.meta.courseName}
        </Text>
        <Pressable onPress={confirmFinish} accessibilityRole="button" hitSlop={spacing.sm} style={styles.topAction}>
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

      {/* The footer owns the home-indicator inset rather than the screen around it,
          so its fill reaches the bezel instead of stopping short and letting the page
          background show through as a stripe. The inset is the padding, not an
          addition to it — that is what the tab bar this footer stands in for does,
          and stacking `spacing.md` on top of it made this bar 12pt taller than every
          other bottom bar in the app. Devices with no home indicator report 0 and
          fall back to a real pad. */}
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        <Button
          title="⟲ Undo"
          onPress={onUndo}
          variant="ghost"
          disabled={quick || shots.length === 0}
        />
        {/* Zooming out to the card is a footer action, not a header one: it belongs
            where the thumb already is, beside the other two things you do between
            shots. */}
        <Button
          title="Scorecard"
          onPress={() => {
            tapFeedback();
            navigation.navigate('RoundScorecard');
          }}
          variant="ghost"
        />
        {nextHole === undefined ? (
          <Button title="Finish round" onPress={confirmFinish} loading={finishing} variant="dark" />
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
