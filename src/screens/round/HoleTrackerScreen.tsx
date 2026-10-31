import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Crypto from 'expo-crypto';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../../components/Button';
import { toParTone } from '../../components/shotTone';
import { ErrorText } from '../../components/ErrorText';
import { YardageLine, type YardageNote } from '../../components/YardageLine';
import { GroupStandingsLine } from '../../components/GroupStandingsLine';
import { InviteBar } from '../../components/InviteBar';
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
import { useAuth } from '../../hooks/useAuth';
import { useGroupCard } from '../../hooks/useGroupCard';
import { standingsLine, withLocalRound } from '../../group/standings';
import { useClubBag } from '../../hooks/useClubBag';
import { useDiscardRound } from '../../hooks/useDiscardRound';
import { useFinishRound } from '../../hooks/useFinishRound';
import { useNetwork } from '../../hooks/useNetwork';
import { useRoundGeo } from '../../hooks/useRoundGeo';
import { holeGeometry } from '../../geo/courseGeometry';
import { captureStartPosition, type LastLog } from '../../geo/shotPosition';
import { canMarkGreen, greenYardages, MARK_MAX_ACCURACY_M } from '../../geo/yardage';
import type { RoundStackParamList } from '../../navigation/types';
import { formatToPar, holePutts, holeScore, roundTotals } from '../../round/scoring';
import { createShot, defaultPurposeForNextShot, type ShotInput } from '../../round/shotDefaults';
import { colors, hitSize, radii, sizes, spacing, typography } from '../../theme';
import { CLUBS, type Club, type Shot, type ShotPurpose } from '../../types/domain';

type Props = NativeStackScreenProps<RoundStackParamList, 'HoleTracker'>;

/**
 * The core loop (§6.1). Everything above the footer is one hole:
 *
 *   ‹ 7 ›  Par 4 · 412y · HCP 3          +2
 *   F 131   M 142   B 156
 *   1  Dr   Right · Good · Playable
 *   2  7i   Short-Right · 42ft
 *   [ entry panel ]
 *   ⟲ Undo      Scorecard      Next hole →
 *
 * Local state is authoritative the whole time — every tap lands in the reducer and
 * AsyncStorage first, and the sync worker catches up whenever there's signal (§5).
 */
export function HoleTrackerScreen({ navigation }: Props) {
  const { round, dispatch, failedHoles, retryFailedSyncs } = useActiveRound();
  const { isOnline } = useNetwork();
  const insets = useSafeAreaInsets();
  const { clubs, loading: bagLoading } = useClubBag();
  const { fix, permission, geometry } = useRoundGeo();
  const { user } = useAuth();

  // B3: in a group, the tracker gains exactly one line — the standings — and no tap.
  // It reads the group card in the background; the shot path never waits on it.
  const groupId = round?.meta.groupId ?? null;
  const { card: groupCard } = useGroupCard(groupId);
  const groupLine = useMemo(
    () => (groupCard ? standingsLine(withLocalRound(groupCard, round), user?.id ?? null) : null),
    [groupCard, round, user?.id],
  );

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
   *
   * Only when the hole actually changed, though. The hole map is pushed over this
   * screen too, and a golfer who checks a carry mid-edit should come back to the
   * edit they left, not to a reset panel.
   */
  const currentHoleNumber = round?.currentHole ?? null;
  const holeWhenLeft = useRef<number | null>(null);
  const currentHoleRef = useRef(currentHoleNumber);
  currentHoleRef.current = currentHoleNumber;
  useFocusEffect(
    useCallback(() => {
      if (holeWhenLeft.current !== null && holeWhenLeft.current !== currentHoleRef.current) {
        setEditingShotId(null);
        setPurposeOverride(null);
      }
      return () => {
        holeWhenLeft.current = currentHoleRef.current;
      };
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

  /** The previous shot logged this round, for the catch-up guardrail (A4). */
  const lastLog = useRef<LastLog | null>(null);

  const onCommit = useCallback(
    (input: ShotInput) => {
      if (!hole) return;

      if (editingShot) {
        // An edit keeps where the shot was played from: re-picking the club is not
        // a reason to move it, and the golfer is no longer standing there (A4).
        const shot = createShot(input, {
          id: editingShot.id,
          shotNumber: editingShot.shotNumber,
          startPosition: editingShot.startPosition ?? null,
        });
        dispatch({ type: 'UPDATE_SHOT', holeNumber: hole.holeNumber, shotId: editingShot.id, shot });
        return;
      }

      // Where the golfer is standing *is* where this shot was hit from — no tap,
      // just the latest fix, and nothing at all whenever that inference looks shaky.
      const now = Date.now();
      const { position } = captureStartPosition({
        fix,
        now,
        lastLog: lastLog.current,
        green: hole.green ?? null,
        tee:
          holeGeometry(geometry, hole.holeNumber)?.holeLine?.[0] ??
          shots.find((s) => s.startPosition)?.startPosition ??
          null,
      });
      lastLog.current = { at: now, fix };

      const shot = createShot(input, { shotNumber: shots.length + 1, startPosition: position });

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
    [dispatch, editingShot, hole, holeNumbers, navigation, shots, goToHole, fix, geometry],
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

  /**
   * "Mark this green" (A3). A confirm, because a mark is shared data and is stood
   * by for the rest of the round — and a fix too loose to be worth sharing is
   * refused with the reason rather than quietly stored (A1: accuracy ≤ 15 m).
   */
  const onMarkGreen = useCallback(() => {
    if (!hole || !fix) return;
    if (fix.accuracyM > MARK_MAX_ACCURACY_M) {
      Alert.alert(
        'GPS is still settling',
        `Your position is good to about ${Math.round(fix.accuracyM)} m right now. Give it a moment and try again.`,
      );
      return;
    }
    const mark = { id: Crypto.randomUUID(), lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracyM };
    const holeNumber = hole.holeNumber;
    Alert.alert(
      'Mark this green?',
      'Stand in the middle of the green. This spot becomes the green for your yardages on this hole, and helps other golfers once a few of you agree on it.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark it',
          onPress: () => {
            commitFeedback();
            dispatch({ type: 'MARK_GREEN', holeNumber, mark });
          },
        },
      ],
    );
  }, [dispatch, fix, hole]);

  /** Back to the tabs without clearing local state — the Overview card resumes it (§5.4). */
  const exitToTabs = useCallback(() => {
    navigation.getParent()?.goBack();
  }, [navigation]);

  const { confirmDiscard } = useDiscardRound(exitToTabs);

  /**
   * Leaving and cancelling are different intentions, so this asks which one.
   * "Keep for later" is the safe default and the first option; discarding is
   * destructive, spelled out, and never the accidental outcome of tapping Leave.
   */
  const onLeave = useCallback(() => {
    Alert.alert('Leave this round?', 'You can come back to it from the Overview tab.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Keep for later', style: 'default', onPress: exitToTabs },
      { text: 'Discard round', style: 'destructive', onPress: confirmDiscard },
    ]);
  }, [confirmDiscard, exitToTabs]);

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

  // The yardage line. Middle measures to the hole's snapshotted centre; front and
  // back need the green's outline, which only an OSM green has.
  const geo = holeGeometry(geometry, hole.holeNumber);
  const green = hole.green ?? null;
  const yardages = greenYardages(fix, green, green?.source === 'OSM' ? geo?.greenPolygons ?? [] : []);
  const yardageNote: YardageNote =
    permission === 'denied'
      ? 'LOCATION_OFF'
      : !green
        ? 'NO_GREEN'
        : !fix
          ? 'WAITING'
          : null;
  const showMarkGreen = canMarkGreen({
    fix,
    centre: green,
    hole: geo,
    playedToGreen: shots.some(
      (s) => s.purpose === 'ATTACK_GREEN' || s.purpose === 'SHORT_GAME' || s.purpose === 'PUTT',
    ),
  });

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
        <Pressable onPress={() => confirmFinish()} accessibilityRole="button" hitSlop={spacing.sm} style={styles.topAction}>
          <Text style={[styles.topActionText, styles.topActionRight]}>
            {finishing ? 'Saving…' : 'Finish'}
          </Text>
        </Pressable>
      </View>

      <View style={styles.headerBlock}>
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
            <Text style={[styles.scoreValue, { color: toParTone(totals.toPar) }]}>
              {formatToPar(totals.toPar)}
            </Text>
            <Text style={styles.scoreLabel}>
              {totals.holesScored > 0 ? `THRU ${totals.holesScored}` : 'THRU 0'}
            </Text>
          </View>
        </View>

        <YardageLine
          yardages={yardages}
          note={yardageNote}
          onMarkGreen={showMarkGreen ? onMarkGreen : undefined}
          onOpenMap={() => {
            tapFeedback();
            navigation.navigate('HoleMap', { holeNumber: hole.holeNumber });
          }}
        />
      </View>

      {groupId && groupLine && groupLine.length > 1 ? (
        <GroupStandingsLine entries={groupLine} onPress={() => navigation.navigate('Group')} />
      ) : null}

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
              onCommit={onCommit}
            />
          </>
        )}

        <ErrorText message={finishError} />
      </ScrollView>

      {/* The invite bar (B3.1) docks here, directly above the footer and in the layout:
          the scroll view above shrinks by its height, so it never covers the entry
          panel and every target keeps its 44pt. Nothing renders without an invite. */}
      <InviteBar />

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
          <Button title="Finish round" onPress={() => confirmFinish()} loading={finishing} variant="dark" />
        ) : (
          <Button title="Next hole →" onPress={() => goToHole(nextHole)} variant="dark" />
        )}
      </View>
    </Screen>
  );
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

  headerBlock: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingBottom: spacing.xs,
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
