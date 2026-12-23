import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { holeGeometry } from '../../geo/courseGeometry';
import { isOutOfRange, mapOrigin, REACHED_M } from '../../geo/holeMap';
import { distanceM, type LatLng } from '../../geo/math';
import { captureStartPosition, type LastLog } from '../../geo/shotPosition';
import { useActiveRound } from '../../hooks/useActiveRound';
import { shotRange } from '../../geo/shotRange';
import { useClubBag } from '../../hooks/useClubBag';
import { useRoundGeo } from '../../hooks/useRoundGeo';
import { createShot, defaultPurposeForNextShot, type ShotInput } from '../../round/shotDefaults';
import type { LocalHole } from '../../round/types';
import { colors, hitSize, radii, sizes, spacing, typography } from '../../theme';
import { CLUBS, type Club, type Shot, type ShotPurpose } from '../../types/domain';
import { Button } from '../Button';
import { ErrorText } from '../ErrorText';
import { InviteBar } from '../InviteBar';
import { EntryPanel } from './EntryPanel';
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
  /** The putt has dropped. The hole is over, and so is the visit to shot entry. */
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
  const mapped = holeGeometry(geometry, hole.holeNumber);
  const nextShot = `${hole.holeNumber}:${shots.length}`;
  const holding = held?.shot === nextShot && (!fix || distanceM(held.at, fix) < REACHED_M);
  const outOfRange = holding
    ? held.outOfRange
    : isOutOfRange({
        fix,
        hole: mapped,
        green: hole.green ?? mapped?.greenCentre ?? null,
        lastPlayedFrom: shots[shots.length - 1]?.startPosition ?? null,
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

  /** The previous shot logged this round, for the catch-up guardrail (A4). */
  const lastLog = useRef<LastLog | null>(null);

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

      // Where the golfer is standing *is* where this shot was hit from — no tap,
      // just the latest fix, and nothing at all whenever that inference looks shaky.
      const now = Date.now();
      // Holes can be browsed from anywhere, so a shot logged on one the golfer isn't
      // standing on says nothing about where it was hit.
      const geo = holeGeometry(geometry, hole.holeNumber);
      const onHole = mapOrigin(fix, geo, hole.green ?? null)?.fromTee === false;
      const { position } = captureStartPosition({
        fix: onHole ? fix : null,
        now,
        lastLog: lastLog.current,
        green: hole.green ?? null,
        tee:
          geo?.holeLine?.[0] ??
          shots.find((s) => s.startPosition)?.startPosition ??
          null,
      });
      lastLog.current = { at: now, fix };

      const shot = createShot(input, { shotNumber: shots.length + 1, startPosition: position });

      dispatch({ type: 'ADD_SHOT', holeNumber: hole.holeNumber, shot });
      setPurposeOverride(null);

      if (shot.purpose === 'PUTT' && shot.made) onHoledOut();
    },
    [dispatch, editingShot, hole, onHoledOut, shots, fix, geometry],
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
