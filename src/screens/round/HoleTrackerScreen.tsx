import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Crypto from 'expo-crypto';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../../components/Button';
import { GroupStandingsLine } from '../../components/GroupStandingsLine';
import { HoleMap } from '../../components/HoleMap';
import { Icon } from '../../components/Icon';
import { InviteBar } from '../../components/InviteBar';
import { LoadingView } from '../../components/LoadingView';
import { MarkPill } from '../../components/MarkPill';
import { MapTroubleBanner } from '../../components/MapTroubleBanner';
import { NoConnectionBanner } from '../../components/NoConnectionBanner';
import { RoundSheet } from '../../components/RoundSheet';
import { Screen } from '../../components/Screen';
import { ShotEntry } from '../../components/shot-entry/ShotEntry';
import { commitFeedback, tapFeedback } from '../../components/shot-entry/feedback';
import { toParTone } from '../../components/shotTone';
import { YardageLine, type YardageNote } from '../../components/YardageLine';
import { useMissQuestionSetting } from '../../hooks/useMissQuestionSetting';
import { holeGeometry } from '../../geo/courseGeometry';
import { gridUnder } from '../../geo/greenSurface';
import { holePath, mapOrigin, measuredHoleYards, REACHED_M } from '../../geo/holeMap';
import { distanceM, yardsBetween } from '../../geo/math';
import { hasMovedOn, isUsable } from '../../geo/teeWatch';
import { playsLike } from '../../geo/elevation';
import { canMarkGreen, greenYardages, type Fix } from '../../geo/yardage';
import { standingsLine, withLocalRound } from '../../group/standings';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useAuth } from '../../hooks/useAuth';
import { useDiscardRound } from '../../hooks/useDiscardRound';
import { useFinishRound } from '../../hooks/useFinishRound';
import { useGroupCard } from '../../hooks/useGroupCard';
import { useInvites } from '../../hooks/useInvites';
import { useNetwork } from '../../hooks/useNetwork';
import { useRoundGeo } from '../../hooks/useRoundGeo';
import type { RoundStackParamList } from '../../navigation/types';
import { asksReason, formatToPar, furthestHole, roundTotals } from '../../round/scoring';
import { finishedInPlay, nextMark, startOf } from '../../round/starts';
import { colors, hitSize, mapOverlay, radii, sizes, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<RoundStackParamList, 'HoleTracker'>;

/** How long a mark's distance, and its Undo, stay up. */
const MARK_SHOWN_MS = 12_000;
/** Within this of the tee, the golfer hasn't walked to their drive yet. */
const TEE_CLEAR_M = 10;
/** The same for any other shot, kept small: a duffed one still counts. */
const BALL_CLEAR_M = 3;

function refuseLooseFix(fix: Fix) {
  Alert.alert(
    'GPS is still settling',
    `Your position is good to about ${Math.round(fix.accuracyM)} m right now. Give it a moment and try again.`,
  );
}

/**
 * The round, while it is being played. One screen with two depths:
 *
 *   the map        ✕      4  PAR 5 · 521Y         +2
 *                  (the hole, edge to edge)
 *                  ‹ 3                           5 ›
 *                  F 367  M 383  B 394     [Log shot]
 *
 *   shot entry     slides up over it, and stays until it is closed
 *
 * The map is what a golfer looks at walking to the ball; shots are logged between
 * times. The controls along the top belong to the round rather than to either depth,
 * so reading the score and leaving work the same from both. Changing hole is at the foot
 * of the map, under the thumb; entry covers that, so there the arrows are up top. The
 * scorecard and the group card are pushed over the top and come back here.
 */
export function HoleTrackerScreen({ navigation, route }: Props) {
  const [missQuestionOn] = useMissQuestionSetting();
  const { round, dispatch, failedHoles, retryFailedSyncs } = useActiveRound();
  const { isOnline } = useNetwork();
  const { fix, permission, geometry, mapTrouble, retryMap, elevation, greens } = useRoundGeo();
  const { user } = useAuth();
  const { invites } = useInvites();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();

  const [entryOpen, setEntryOpen] = useState(false);
  const openEntry = useCallback(() => {
    tapFeedback();
    setEntryOpen(true);
  }, []);
  const closeEntry = useCallback(() => {
    tapFeedback();
    setEntryOpen(false);
  }, []);

  // A hole tapped on the scorecard was tapped to be edited, so it lands in entry.
  const wantsEntry = route.params?.entry ?? false;
  useEffect(() => {
    if (!wantsEntry) return;
    setEntryOpen(true);
    navigation.setParams({ entry: undefined });
  }, [navigation, wantsEntry]);

  // B3: in a group, one line — the standings — and no tap. It reads the group card in
  // the background; the shot path never waits on it.
  const groupId = round?.meta.groupId ?? null;
  const { card: groupCard } = useGroupCard(groupId);
  const groupLine = useMemo(
    () => (groupCard ? standingsLine(withLocalRound(groupCard, round), user?.id ?? null) : null),
    [groupCard, round, user?.id],
  );

  const onFinished = useCallback(
    (roundId: string) => navigation.replace('RoundSummary', { roundId }),
    [navigation],
  );
  const { finishing, error: finishError, clearError, confirmFinish } = useFinishRound(onFinished);

  const holeNumbers = useMemo(
    () => (round ? Object.keys(round.holes).map(Number).sort((a, b) => a - b) : []),
    [round],
  );
  const hole = round ? round.holes[round.currentHole] : undefined;

  const openGreen = useCallback(
    (holeNumber: number) => navigation.navigate('GreenHeatmap', { holeNumber }),
    [navigation],
  );

  const goToHole = useCallback(
    (holeNumber: number) => {
      commitFeedback();
      clearError();
      dispatch({ type: 'SET_CURRENT_HOLE', holeNumber });
    },
    [clearError, dispatch],
  );

  /**
   * "Mark this green" (A3). A confirm, because a mark is shared data and is stood
   * by for the rest of the round — and a fix too loose to be worth sharing is
   * refused with the reason rather than quietly stored (A1: accuracy ≤ 15 m).
   */
  const onMarkGreen = useCallback(() => {
    if (!hole || !fix) return;
    if (!isUsable(fix)) {
      refuseLooseFix(fix);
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

  /**
   * "Mark drive" (A4): the ball is here. One tap and no confirm, since it is undone as
   * easily, and a wrong one can be dragged on the map later.
   */
  const [lastMark, setLastMark] = useState<{ holeNumber: number; startNumber: number; text: string } | null>(null);
  useEffect(() => {
    if (!lastMark) return;
    const timer = setTimeout(() => setLastMark(null), MARK_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [lastMark]);

  const markStart = useCallback(
    (startNumber: number, textAt: (at: Fix) => string) => {
      if (!hole || !fix) return;
      if (!isUsable(fix)) {
        refuseLooseFix(fix);
        return;
      }
      commitFeedback();
      const { holeNumber } = hole;
      dispatch({
        type: 'SET_START',
        holeNumber,
        startNumber,
        position: { lat: fix.lat, lng: fix.lng, accuracyM: Math.round(fix.accuracyM * 10) / 10, source: 'MARK' },
      });
      setLastMark({ holeNumber, startNumber, text: textAt(fix) });
    },
    [dispatch, fix, hole],
  );

  const undoMark = useCallback(() => {
    if (!lastMark) return;
    tapFeedback();
    dispatch({ type: 'SET_START', holeNumber: lastMark.holeNumber, startNumber: lastMark.startNumber, position: null });
    setLastMark(null);
  }, [dispatch, lastMark]);

  /** Back to the tabs without clearing local state — the Overview card resumes it (§5.4). */
  const exitToTabs = useCallback(() => {
    navigation.getParent()?.goBack();
  }, [navigation]);

  const { confirmDiscard } = useDiscardRound(exitToTabs);

  /**
   * Everything that ends a sitting with the round, in one place. "Keep for later" is
   * the safe default; discarding is spelled out and confirms again.
   */
  const onLeave = useCallback(() => {
    Alert.alert('Leave this round?', 'You can come back to it from the Overview tab.', [
      { text: 'Keep for later', style: 'default', onPress: exitToTabs },
      { text: 'Finish round', style: 'default', onPress: () => confirmFinish() },
      { text: 'Discard round', style: 'destructive', onPress: confirmDiscard },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [confirmDiscard, confirmFinish, exitToTabs]);

  /**
   * A made putt ends the hole, so entry closes and the next hole's map is up for the walk
   * to its tee (§6.2) — the one time the sheet closes itself. After the last hole there is
   * no next tee: the round is over bar the paperwork, and the card comes up instead.
   */
  const onHoledOut = useCallback(
    (nextHole: number | undefined) => {
      setEntryOpen(false);
      if (nextHole !== undefined) {
        goToHole(nextHole);
        return;
      }
      commitFeedback();
      navigation.navigate('RoundScorecard', { holedOut: true });
    },
    [goToHole, navigation],
  );

  /**
   * The question left unanswered, and the golfer gone on to the next hole: go with them, or
   * their next mark lands on this one. Only for the hole just played. Someone who logged it
   * from the next tee was there before the question was, so they get until they walk on.
   */
  const following = hole ? holeNumbers[holeNumbers.indexOf(hole.holeNumber) + 1] : undefined;
  const pending =
    round && hole && following !== undefined && missQuestionOn && asksReason(hole) && !hole.missReason &&
    furthestHole(round) === hole.holeNumber
      ? hole.holeNumber
      : null;
  const askedAt = useRef<{ holeNumber: number; fix: Fix; alreadyThere: boolean } | null>(null);
  useEffect(() => {
    if (pending === null || following === undefined || !fix) {
      if (pending === null) askedAt.current = null;
      return;
    }
    const there = hasMovedOn(fix, holeGeometry(geometry, following), hole?.green ?? null);
    if (askedAt.current?.holeNumber !== pending) {
      askedAt.current = { holeNumber: pending, fix, alreadyThere: there };
      return;
    }
    const { alreadyThere, fix: from } = askedAt.current;
    if (alreadyThere ? isUsable(fix) && distanceM(fix, from) > REACHED_M : there) {
      setEntryOpen(false);
      goToHole(following);
    }
  }, [pending, following, fix, geometry, hole?.green, goToHole]);

  // The dock is the sheet's closed end, so a swipe up on it opens the sheet.
  const open = useRef(openEntry);
  open.current = openEntry;
  const dockPan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy < -8 && -g.dy > Math.abs(g.dx),
      onPanResponderRelease: (_, g) => {
        if (g.dy < -20) open.current();
      },
    }),
  ).current;
  const [dockHeight, setDockHeight] = useState(0);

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

  // Middle measures to the hole's snapshotted centre; front and back need the green's
  // outline, which only an OSM green has. Measured from the tee when the golfer isn't
  // on this hole, the same as the line drawn on the map.
  const geo = holeGeometry(geometry, hole.holeNumber);
  const green = hole.green ?? null;
  const mapGreen = green ?? geo?.greenCentre ?? null;
  const origin = mapOrigin(fix, geo, mapGreen);
  const yardages = greenYardages(
    origin?.point ?? null,
    mapGreen,
    mapGreen?.source === 'OSM' ? geo?.greenPolygons ?? [] : [],
  );
  const holeYards = hole.yardage ?? measuredHoleYards(holePath(geo, mapGreen));
  const yardageNote: YardageNote =
    permission === 'denied' ? 'LOCATION_OFF' : !mapGreen ? (mapTrouble ? 'NO_MAP' : 'NO_GREEN') : !fix ? 'WAITING' : null;
  const showMarkGreen = canMarkGreen({
    fix,
    centre: green,
    hole: geo,
    playedToGreen: hole.shots.some(
      (s) => s.purpose === 'ATTACK_GREEN' || s.purpose === 'SHORT_GAME' || s.purpose === 'PUTT',
    ),
  });

  // Marking is for the hole underfoot, not one being looked at from another.
  const onThisHole = fix !== null && origin?.fromTee === false;
  const mark = onThisHole ? nextMark(hole) : null;
  // Still standing where this shot is played from: it hasn't been hit, or walked to, yet.
  // Also what stops a second tap on the button from marking the next shot too.
  const playedFrom = mark ? startOf(hole, mark.shotNumber) : null;
  const notYet =
    playedFrom !== null && fix !== null &&
    distanceM(fix, playedFrom) < (mark?.shotNumber === 1 ? TEE_CLEAR_M : BALL_CLEAR_M);
  const onMarkBall = () => {
    if (!mark) return;
    const from = finishedInPlay(hole, mark.shotNumber) ? playedFrom : null;
    const name = mark.name.charAt(0).toUpperCase() + mark.name.slice(1);
    markStart(mark.shotNumber + 1, (at) => (from ? `${name} ${yardsBetween(from, at)}y` : `${name} marked`));
  };

  const hasGreenMap = gridUnder(greens, geo?.greenPolygons ?? []) !== null;

  const controlsTop = insets.top + spacing.xs;
  const controlsBottom = controlsTop + hitSize.min + spacing.sm;

  const yardageLine = (action: ReactNode) => (
    <View style={styles.yardage}>
      <YardageLine
        yardages={yardages}
        playsLike={playsLike(elevation, origin?.point ?? null, mapGreen)}
        note={yardageNote}
        onMarkGreen={showMarkGreen ? onMarkGreen : undefined}
        action={action}
      />
    </View>
  );
  const standings =
    groupId && groupLine && groupLine.length > 1 ? (
      <GroupStandingsLine entries={groupLine} onPress={() => navigation.navigate('Group')} />
    ) : null;
  const banner = (
    <NoConnectionBanner isOnline={isOnline} failedHoleCount={failedHoles.length} onRetry={retryFailedSyncs} />
  );

  return (
    <View style={styles.root}>
      {/* White on satellite here; the app's own dark one again on whatever is pushed over. */}
      {focused ? <StatusBar style="light" /> : null}

      <HoleMap holeNumber={hole.holeNumber} insetTop={controlsBottom} insetBottom={dockHeight} />

      <HoleStep label="Previous hole" to={previousHole} side="left" dockHeight={dockHeight} onGo={goToHole} />
      <HoleStep label="Next hole" to={nextHole} side="right" dockHeight={dockHeight} onGo={goToHole} />
      <View style={[styles.markSlot, { bottom: stepBottom(dockHeight) }]} pointerEvents="box-none">
        <MarkPill
          result={lastMark?.holeNumber === hole.holeNumber ? lastMark.text : null}
          onUndo={undoMark}
          markName={mark && !notYet ? mark.name : null}
          onMark={onMarkBall}
        />
      </View>

      <View
        style={styles.dock}
        onLayout={(e) => setDockHeight(e.nativeEvent.layout.height)}
        accessibilityElementsHidden={entryOpen}
      >
        {standings}
        <View {...dockPan.panHandlers} style={invites.length > 0 ? null : { paddingBottom: insets.bottom }}>
          {yardageLine(<Button title="Log shot" onPress={openEntry} variant="dark" />)}
        </View>
        <InviteBar bottomInset />
      </View>

      <RoundSheet
        open={entryOpen}
        onClose={closeEntry}
        top={controlsBottom}
        header={yardageLine(<Button title="Map" onPress={closeEntry} variant="secondary" />)}
      >
        {standings}
        <View style={styles.sheetBanner}>{banner}</View>
        <ShotEntry
          hole={hole}
          nextHole={nextHole}
          finishing={finishing}
          finishError={finishError}
          onGoToHole={goToHole}
          onFinish={() => confirmFinish()}
          onOpenScorecard={() => {
            tapFeedback();
            navigation.navigate('RoundScorecard');
          }}
          onHoledOut={() => onHoledOut(nextHole)}
        />
      </RoundSheet>

      <View style={[styles.controls, { top: controlsTop }]} pointerEvents="box-none">
        <Pressable
          onPress={onLeave}
          accessibilityRole="button"
          accessibilityLabel="Leave the round"
          style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
        >
          <Text style={styles.arrow}>✕</Text>
        </Pressable>

        <View style={[styles.chip, styles.holeChip, !entryOpen && styles.holeChipAlone]}>
          {entryOpen ? <HoleArrow label="Previous hole" glyph="‹" to={previousHole} onGo={goToHole} /> : null}
          <View style={styles.hole} accessible accessibilityLabel={`Hole ${hole.holeNumber}, par ${hole.par}`}>
            <Text style={styles.holeNumber}>{hole.holeNumber}</Text>
            <View>
              <Text style={styles.holePar}>PAR {hole.par}</Text>
              <Text style={styles.holeYards}>{holeYards === null ? '—' : `${holeYards}Y`}</Text>
            </View>
          </View>
          {entryOpen ? <HoleArrow label="Next hole" glyph="›" to={nextHole} onGo={goToHole} /> : null}
        </View>

        {/* The running total is the way to the card it is the total of. */}
        <Pressable
          onPress={() => {
            tapFeedback();
            navigation.navigate('RoundScorecard');
          }}
          accessibilityRole="button"
          accessibilityLabel={`${formatToPar(totals.toPar)} through ${totals.holesScored}. Opens the scorecard.`}
          style={({ pressed }) => [styles.chip, styles.scoreChip, pressed && styles.pressed]}
        >
          <Text style={[styles.score, { color: toParTone(totals.toPar, { onInk: true }) }]}>
            {finishing ? '…' : formatToPar(totals.toPar)}
          </Text>
          <Text style={styles.holePar}>THRU {totals.holesScored}</Text>
        </Pressable>
      </View>

      {entryOpen ? null : (
        <View style={[styles.underControls, { top: controlsBottom }]} pointerEvents="box-none">
          {banner}
          {mapTrouble && isOnline ? (
            <MapTroubleBanner
              retrying={mapTrouble === 'RETRYING'}
              onRetry={() => {
                tapFeedback();
                retryMap();
              }}
            />
          ) : null}
          {/* Under the score, at the end of the map the green is drawn at. */}
          {hasGreenMap ? (
            <Pressable
              onPress={() => {
                tapFeedback();
                openGreen(hole.holeNumber);
              }}
              accessibilityRole="button"
              accessibilityLabel="Green slopes"
              style={({ pressed }) => [styles.chip, styles.greenChip, pressed && styles.pressed]}
            >
              <Icon name="green" color={colors.textInverse} />
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}

/**
 * The next or previous hole, in a bottom corner of the map. Named by its number, so a golfer
 * on a shotgun start or skipping about knows where it goes. Gone at either end of the round.
 */
/** The row the hole buttons share: above Apple's logo on the left and our own credit on the right. */
const stepBottom = (dockHeight: number) => dockHeight + spacing.xs + sizes.mapCreditHeight + spacing.sm;

function HoleStep({
  label,
  to,
  side,
  dockHeight,
  onGo,
}: {
  label: string;
  to: number | undefined;
  side: 'left' | 'right';
  dockHeight: number;
  onGo: (holeNumber: number) => void;
}) {
  if (to === undefined) return null;
  return (
    <Pressable
      onPress={() => onGo(to)}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${to}`}
      style={({ pressed }) => [
        styles.step,
        side === 'left' ? styles.stepLeft : styles.stepRight,
        { bottom: stepBottom(dockHeight) },
        pressed && styles.pressed,
      ]}
    >
      {side === 'left' ? <Text style={styles.arrow}>‹</Text> : null}
      <Text style={styles.stepNumber}>{to}</Text>
      {side === 'right' ? <Text style={styles.arrow}>›</Text> : null}
    </Pressable>
  );
}

function HoleArrow({
  label,
  glyph,
  to,
  onGo,
}: {
  label: string;
  glyph: string;
  to: number | undefined;
  onGo: (holeNumber: number) => void;
}) {
  return (
    <Pressable
      onPress={() => to !== undefined && onGo(to)}
      disabled={to === undefined}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.arrowButton, to === undefined && styles.disabled, pressed && styles.pressed]}
    >
      <Text style={styles.arrow}>{glyph}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceInverse },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  emptyTitle: { ...typography.itemTitle, color: colors.text },

  controls: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  chip: {
    minWidth: hitSize.min,
    height: hitSize.min,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: mapOverlay.labelScrim,
  },
  holeChip: { flexDirection: 'row' },
  holeChipAlone: { paddingHorizontal: spacing.lg },
  step: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minWidth: hitSize.matrixCell,
    height: hitSize.panelButton,
    borderRadius: radii.pill,
    backgroundColor: mapOverlay.labelScrim,
  },
  markSlot: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  stepLeft: { left: spacing.sm },
  stepRight: { right: spacing.sm },
  stepNumber: { ...typography.statValueSm, color: colors.textInverse },
  arrowButton: { width: hitSize.chip, height: hitSize.min, alignItems: 'center', justifyContent: 'center' },
  arrow: { ...typography.figureLg, color: colors.textInverse },
  hole: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  holeNumber: { ...typography.statValue, color: colors.textInverse },
  holePar: { ...typography.count, color: colors.textInverseMuted },
  holeYards: { ...typography.yardageSm, color: colors.textInverse },
  scoreChip: { paddingHorizontal: spacing.md },
  score: { ...typography.figureLg },
  disabled: { opacity: 0.25 },
  pressed: { opacity: 0.6 },

  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.background,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    overflow: 'hidden',
  },
  yardage: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  underControls: { position: 'absolute', left: spacing.md, right: spacing.md, gap: spacing.sm },
  greenChip: { alignSelf: 'flex-end' },
  sheetBanner: { paddingHorizontal: spacing.lg },
});
