import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useMissQuestionSetting } from '../../hooks/useMissQuestionSetting';
import { holeGeometry } from '../../geo/courseGeometry';
import { isOutOfRange, REACHED_M } from '../../geo/holeMap';
import { distanceM, type LatLng } from '../../geo/math';
import { shotDistances } from '../../geo/shotDistance';
import { useActiveRound } from '../../hooks/useActiveRound';
import { shotRange } from '../../geo/shotRange';
import { useClubBag } from '../../hooks/useClubBag';
import { useRoundGeo } from '../../hooks/useRoundGeo';
import { createShot, defaultPurposeForNextShot, type ShotInput } from '../../round/shotDefaults';
import { asksReason } from '../../round/scoring';
import type { LocalHole } from '../../round/types';
import { colors, hitSize, radii, sizes, spacing, typography } from '../../theme';
import { CLUBS, type Club, type MissReason, type Shot, type ShotPurpose } from '../../types/domain';
import { Button } from '../Button';
import { ErrorText } from '../ErrorText';
import { InviteBar } from '../InviteBar';
import { EntryPanel } from './EntryPanel';
import { MissQuestion } from './MissQuestion';
import { PurposeSwitcher } from './PurposeSwitcher';
import { QuickScorePanel } from './QuickScorePanel';
import { ShotFlagsBar } from './ShotFlagsBar';
import { ShotList } from './ShotList';
import { tapFeedback, warnFeedback } from './feedback';

type ShotEntryProps = {
  hole: LocalHole;
  /** Undefined on the last hole, where the footer finishes the round instead. */
  nextHole: number | undefined;
  finishing: boolean;
  finishError: string | null;
  onGoToHole: (holeNumber: number) => void;
  onFinish: () => void;
  onOpenScorecard: () => void;
  /**
   * The hole is over, and so is the visit to shot entry: the putt has dropped, and if that
   * left it over par, the golfer has said why.
   */
  onHoledOut: () => void;
};

/**
 * Everything a hole's shots are entered and corrected with (§6.1) — the body of the
 * sheet that slides over the hole map. It stays mounted while the sheet is closed, so
 * a half-entered shot survives a look at the map.
 *
 * Local state is authoritative the whole time — every tap lands in the reducer and
 * AsyncStorage first, and the sync worker catches up whenever there's signal (§5).
 */
export function ShotEntry({
  hole,
  nextHole,
  finishing,
  finishError,
  onGoToHole,
  onFinish,
  onOpenScorecard,
  onHoledOut,
}: ShotEntryProps) {
  const { dispatch } = useActiveRound();
  const { clubs, loading: bagLoading } = useClubBag();
  const { fix, geometry } = useRoundGeo();
  const [missQuestionOn] = useMissQuestionSetting();
  const insets = useSafeAreaInsets();

  const [editingShotId, setEditingShotId] = useState<string | null>(null);
  const [purposeOverride, setPurposeOverride] = useState<ShotPurpose | null>(null);

  // The hole can be changed from the map, the card or the footer, so the panel's
  // per-hole state is dropped here, on the change itself — otherwise a purpose
  // overridden on hole 5 would still be selected on hole 7.
  useEffect(() => {
    setEditingShotId(null);
    setPurposeOverride(null);
  }, [hole.holeNumber]);

  // The bag comes from the server, and a round can outlast the signal (§5.3). If it
  // never arrived, show every club rather than letting an empty picker block entry.
  const bag = useMemo<Club[]>(
    () => (clubs.length > 0 ? clubs.map((c) => c.club) : bagLoading ? [] : [...CLUBS]),
    [clubs, bagLoading],
  );
  const range = useMemo(() => shotRange(clubs), [clubs]);
  const { shots } = hole;
  const editingShot = useMemo(
    () => shots.find((s) => s.id === editingShotId) ?? null,
    [shots, editingShotId],
  );

  // The suggestion follows the golfer up the hole, but not while they are entering a
  // shot: it would swap the panel under their finger and drop what they'd tapped. So a
  // touch on the panel holds it for as long as they stay where they are.
  const [held, setHeld] = useState<{ shot: string; at: LatLng; outOfRange: boolean } | null>(null);
  // Where they were standing when the last shot went in. Not a position to measure from
  // (A4), only a way to tell whether they've moved since.
  const [loggedAt, setLoggedAt] = useState<{ shot: string; at: LatLng } | null>(null);
  const mapped = holeGeometry(geometry, hole.holeNumber);
  const nextShot = `${hole.holeNumber}:${shots.length}`;
  const holding = held?.shot === nextShot && (!fix || distanceM(held.at, fix) < REACHED_M);
  const outOfRange = holding
    ? held.outOfRange
    : isOutOfRange({
        fix,
        hole: mapped,
        green: hole.green ?? mapped?.greenCentre ?? null,
        lastPlayedFrom: loggedAt?.shot === nextShot ? loggedAt.at : shots[shots.length - 1]?.startPosition ?? null,
        range,
      });
  const holdSuggestion = () => {
    if (fix && !holding) setHeld({ shot: nextShot, at: fix, outOfRange });
  };

  const suggestedPurpose = defaultPurposeForNextShot(hole.par, shots, outOfRange);
  const activePurpose: ShotPurpose =
    purposeOverride ?? editingShot?.purpose ?? suggestedPurpose;

  /** Which shot's inferred flags the bar shows: the one being edited, else the last one. */
  const flagsShot: Shot | null = editingShot ?? shots[shots.length - 1] ?? null;

  const onCommit = useCallback(
    (input: ShotInput) => {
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

      // Where it was hit from comes from the marks, not from where the golfer is standing
      // now: holes get logged from the green (A4). The reducer hands them out.
      const shot = createShot(input, { shotNumber: shots.length + 1 });

      dispatch({ type: 'ADD_SHOT', holeNumber: hole.holeNumber, shot });
      setPurposeOverride(null);
      setLoggedAt(fix ? { shot: `${hole.holeNumber}:${shots.length + 1}`, at: fix } : null);

      // Over par, the question comes first, and its answer moves on (`onAnswer`).
      const holed = shot.purpose === 'PUTT' && shot.made;
      if (holed && !(missQuestionOn && asksReason({ ...hole, shots: [...shots, shot] }))) onHoledOut();
    },
    [dispatch, editingShot, fix, hole, missQuestionOn, onHoledOut, shots],
  );

  const onAnswer = useCallback(
    (reason: MissReason) => {
      tapFeedback();
      dispatch({ type: 'SET_MISS_REASON', holeNumber: hole.holeNumber, reason });
      onHoledOut();
    },
    [dispatch, hole.holeNumber, onHoledOut],
  );

  const onFlagsChange = useCallback(
    (shot: Shot) => {
        dispatch({ type: 'UPDATE_SHOT', holeNumber: hole.holeNumber, shotId: shot.id, shot });
    },
    [dispatch, hole],
  );

  const onDelete = useCallback(
    (shot: Shot) => {
        dispatch({ type: 'DELETE_SHOT', holeNumber: hole.holeNumber, shotId: shot.id });
      if (shot.id === editingShotId) setEditingShotId(null);
    },
    [dispatch, editingShotId, hole],
  );

  const onUndo = useCallback(() => {
    if (shots.length === 0) return;
    warnFeedback();
    setEditingShotId(null);
    setPurposeOverride(null);
    dispatch({ type: 'UNDO_SHOT', holeNumber: hole.holeNumber });
  }, [dispatch, hole, shots.length]);

  const onToggleQuick = useCallback(() => {
    tapFeedback();
    setEditingShotId(null);
    setPurposeOverride(null);
    dispatch({
      type: 'SET_TRACKING_MODE',
      holeNumber: hole.holeNumber,
      mode: hole.trackingMode === 'QUICK' ? 'FULL' : 'QUICK',
    });
  }, [dispatch, hole]);

  const quick = hole.trackingMode === 'QUICK';
  // Takes the panel's place: there is no next shot to enter. Tapping a shot in the list
  // still opens it to be corrected, and Undo brings the panel back.
  const asking = missQuestionOn && asksReason(hole) && !editingShot;
  const distances = shotDistances(shots, hole.green ?? null, hole.starts?.[shots.length + 1]);

  // Remounting on any of these resets the panel's draft state, which is why no panel
  // needs a reset effect.
  const panelKey = `${hole.holeNumber}:${activePurpose}:${editingShotId ?? `new-${shots.length}`}`;

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        keyboardShouldPersistTaps="handled"
      >
        {quick ? null : (
          <ShotList
            shots={shots}
            distances={distances}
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

        {asking ? null : (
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
        )}

        {asking ? null : quick ? (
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
            <View onTouchStart={holdSuggestion}>
              <EntryPanel
                key={panelKey}
                purpose={activePurpose}
                bag={bag}
                par={hole.par}
                shot={editingShot}
                onCommit={onCommit}
              />
            </View>
          </>
        )}

        <ErrorText message={finishError} />
      </ScrollView>

      {asking ? <MissQuestion value={hole.missReason ?? null} onAnswer={onAnswer} /> : null}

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
          onPress={onOpenScorecard}
          variant="ghost"
        />
        {nextHole === undefined ? (
          <Button title="Finish round" onPress={onFinish} loading={finishing} variant="dark" />
        ) : (
          <Button title="Next hole →" onPress={() => onGoToHole(nextHole)} variant="dark" />
        )}
      </View>
    </View>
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
  root: { flex: 1 },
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
