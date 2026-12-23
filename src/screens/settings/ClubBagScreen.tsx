import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '../../components/Button';
import { DragList } from '../../components/DragList';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { useClubBag } from '../../hooks/useClubBag';
import { useClubDistances } from '../../hooks/useStats';
import type { OverviewStackParamList } from '../../navigation/types';
import { CARRY_YARDS, CLUBS, CLUB_LONG_LABELS, CLUB_LABELS, type Club, type UserClub } from '../../types/domain';
import type { ClubDistance, StatsFilters } from '../../types/stats';
import { colors, hitSize, radii, shadows, sizes, spacing, typography } from '../../theme';

/** The bag is not a stats tab, so its distances ignore the tab filters: all of it. */
const ALL_ROUNDS: StatsFilters = {};

type Props = NativeStackScreenProps<OverviewStackParamList, 'ClubBag'>;

export function ClubBagScreen({ navigation }: Props) {
  const { clubs, loading, error, add, remove, reorder, reset, setCarries } = useClubBag();
  // Read-only, and allowed to fail quietly: the bag still works without it.
  const distances = useClubDistances(ALL_ROUNDS);
  const distanceOf = useMemo(
    () => new Map((distances.data?.clubs ?? []).map((d) => [d.club, d])),
    [distances.data],
  );
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  // The scroll view has to stand down while a row is being dragged; on iOS its pan
  // is native and wins the gesture otherwise.
  const [dragging, setDragging] = useState(false);

  const inBag = useMemo(() => new Set(clubs.map((c) => c.club)), [clubs]);
  const available = useMemo(() => CLUBS.filter((c) => !inBag.has(c)), [inBag]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  function confirmRemove(rowId: string, club: Club) {
    Alert.alert(
      `Remove ${CLUB_LONG_LABELS[club]}?`,
      'Shots you already logged with it are kept — this only changes which clubs the picker offers.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => void run(() => remove(rowId)) },
      ],
    );
  }

  // Carries read as text until Edit, then every one is a field until Done. `drafts` holds
  // what has been typed by club row, and is null when nothing is being edited.
  const [drafts, setDrafts] = useState<Record<string, string> | null>(null);
  const [carryError, setCarryError] = useState<string | null>(null);
  const editing = drafts !== null;

  function changedCarries(typed: Record<string, string>) {
    return clubs.flatMap((c) => {
      const text = typed[c.id];
      const yards = text === undefined ? c.carryYards : parseCarry(text);
      return yards === c.carryYards ? [] : [{ id: c.id, club: c.club, carryYards: yards }];
    });
  }

  async function onDone() {
    if (!drafts || busy) return;
    const changed = changedCarries(drafts);
    const wrong = changed.find((c) => c.carryYards === undefined);
    if (wrong) {
      setCarryError(
        `${CLUB_LONG_LABELS[wrong.club]}: enter ${CARRY_YARDS.min} to ${CARRY_YARDS.max} yards, or leave it blank.`,
      );
      return;
    }
    setCarryError(null);
    setBusy(true);
    const saved = await setCarries(changed.map((c) => ({ id: c.id, carryYards: c.carryYards ?? null })));
    setBusy(false);
    // Not saved: stay in the fields, with what was typed still in them.
    if (saved) setDrafts(null);
  }

  const done = useRef(onDone);
  done.current = onDone;
  const hasCarries = clubs.some((c) => c.club !== 'PUTTER');
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: hasCarries
        ? () => (
            <Pressable
              onPress={() => (editing ? void done.current() : setDrafts({}))}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={editing ? 'Save carries' : 'Edit carries'}
              hitSlop={spacing.md}
              style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}
            >
              <Text style={styles.headerActionText}>{editing ? 'Done' : 'Edit'}</Text>
            </Pressable>
          )
        : undefined,
    });
  }, [navigation, editing, busy, hasCarries]);

  // Going back mid-edit keeps what was typed, as leaving a field always has.
  const leave = useRef(() => {});
  leave.current = () => {
    if (!drafts || busy) return;
    const good = changedCarries(drafts).flatMap(({ id, carryYards }) =>
      carryYards === undefined ? [] : [{ id, carryYards }],
    );
    void setCarries(good);
  };
  useEffect(() => () => leave.current(), []);

  if (loading) return <LoadingView label="Loading your bag" />;

  return (
    <Screen scroll scrollEnabled={!dragging} avoidKeyboard>
      <SectionHeader title="Your bag" subtitle={`${clubs.length} clubs`} />
      <Text style={styles.sectionNote}>Carries set your targets on the hole map.</Text>
      <ErrorText message={carryError ?? error} />

      {/* No Card: a lifted row casts a shadow, and a card that clips to its radius
          would cut it off. The ruled list is the app's default anyway (primer §6). */}
      <View style={styles.list}>
        {clubs.length === 0 ? (
          <View style={styles.emptyBag}>
            <Text style={styles.emptyText}>Your bag is empty.</Text>
            <Button
              title="Restore standard set"
              onPress={() => void run(reset)}
              variant="secondary"
              size="sm"
            />
          </View>
        ) : (
          <DragList
            data={clubs}
            keyOf={(entry) => entry.id}
            rowHeight={ROW_HEIGHT}
            labelOf={(entry) => entry.label ?? CLUB_LONG_LABELS[entry.club]}
            onDragChange={setDragging}
            onReorder={(next) => void run(() => reorder(next))}
            renderItem={({ item: entry, index, dragging, handle }) => (
              <View style={[styles.row, index > 0 && styles.rowDivider, dragging && styles.rowDragging]}>
                <View style={styles.handle} {...handle.handlers} {...handle.a11y}>
                  {/* Three rules, the universal grip. Drawn rather than a glyph so it
                      cannot fall back to tofu on a device missing the character. */}
                  <View style={styles.grip} />
                  <View style={styles.grip} />
                  <View style={styles.grip} />
                </View>

                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{CLUB_LABELS[entry.club]}</Text>
                </View>
                <View style={styles.rowText}>
                  <Text style={styles.rowLabel} numberOfLines={1}>
                    {entry.label ?? CLUB_LONG_LABELS[entry.club]}
                  </Text>
                  {entry.club !== 'PUTTER' ? (
                    <Text style={styles.measured} numberOfLines={1}>
                      {measuredText(distanceOf.get(entry.club) ?? null)}
                    </Text>
                  ) : null}
                </View>

                {entry.club !== 'PUTTER' ? (
                  <Carry
                    entry={entry}
                    draft={drafts?.[entry.id]}
                    onChange={editing ? (text) => setDrafts((d) => ({ ...d, [entry.id]: text })) : null}
                  />
                ) : null}

                <Pressable
                  onPress={() => confirmRemove(entry.id, entry.club)}
                  disabled={busy}
                  accessibilityLabel={`Remove ${CLUB_LONG_LABELS[entry.club]}`}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                >
                  <Text style={[styles.icon, styles.removeIcon]}>×</Text>
                </Pressable>
              </View>
            )}
          />
        )}
      </View>

      <View style={styles.spacer} />

      {adding ? (
        <>
          <SectionHeader
            title="Add a club"
            actionLabel="Done"
            onAction={() => setAdding(false)}
          />
          {available.length === 0 ? (
            <Text style={styles.emptyText}>Every club is already in your bag.</Text>
          ) : (
            <ScrollView horizontal={false} style={styles.chipScroll}>
              <View style={styles.chipWrap}>
                {available.map((club) => (
                  <Pressable
                    key={club}
                    onPress={() => void run(() => add(club))}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${CLUB_LONG_LABELS[club]}`}
                    style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
                  >
                    <Text style={styles.chipText}>{CLUB_LONG_LABELS[club]}</Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          )}
        </>
      ) : (
        <Button title="Add a club" onPress={() => setAdding(true)} variant="secondary" fullWidth />
      )}

      <View style={styles.spacer} />
      <Button
        title="Restore standard set"
        onPress={() => void run(reset)}
        variant="ghost"
        fullWidth
        disabled={busy}
      />
    </Screen>
  );
}

/**
 * A club's median distance (§10 Phase 14), with the count behind it. `—` when no
 * shot with the club has a distance — never "0y", which would read as a club that
 * goes nowhere.
 */
function measuredText(distance: ClubDistance | null): string {
  const yards = distance?.medianYards ?? null;
  if (yards === null || !distance) return 'Median —';
  return `Median ${Math.round(yards)}y · ${distance.observations} shot${distance.observations === 1 ? '' : 's'}`;
}

/** A typed carry: yards, null for an emptied field, undefined for one that isn't a carry. */
function parseCarry(text: string): number | null | undefined {
  if (text.trim() === '') return null;
  const yards = Number(text);
  return Number.isInteger(yards) && yards >= CARRY_YARDS.min && yards <= CARRY_YARDS.max ? yards : undefined;
}

/** The golfer's own carry: a figure to read, or a field while the bag is being edited. */
function Carry({
  entry,
  draft,
  onChange,
}: {
  entry: UserClub;
  /** What has been typed over the saved carry, if anything has. */
  draft: string | undefined;
  /** Null when not editing. */
  onChange: ((text: string) => void) | null;
}) {
  const saved = entry.carryYards === null ? '' : String(entry.carryYards);
  const name = CLUB_LONG_LABELS[entry.club];

  if (!onChange) {
    return (
      <View
        style={styles.carry}
        accessible
        accessibilityLabel={saved ? `${name} carry, ${saved} yards` : `${name}, no carry set`}
      >
        <Text style={[styles.carryText, !saved && styles.carryMissing]}>{saved || '—'}</Text>
        {saved ? <Text style={styles.carryUnit}>y</Text> : null}
      </View>
    );
  }

  return (
    <View style={styles.carry}>
      <TextInput
        value={draft ?? saved}
        onChangeText={(text) => onChange(text.replace(/\D/g, ''))}
        placeholder="—"
        placeholderTextColor={colors.textMuted}
        keyboardType="number-pad"
        returnKeyType="done"
        maxLength={3}
        selectTextOnFocus
        accessibilityLabel={`${name} carry in yards`}
        style={styles.carryInput}
      />
      <Text style={styles.carryUnit}>y</Text>
    </View>
  );
}

/** `DragList` needs a fixed row height; this is the one place it is declared. */
const ROW_HEIGHT = 56;

const styles = StyleSheet.create({
  list: {
    borderTopWidth: sizes.ruleWidth,
    borderBottomWidth: sizes.ruleWidth,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    height: ROW_HEIGHT,
    // Opaque, so a lifted row hides the one it passes rather than blending with it.
    backgroundColor: colors.background,
  },
  rowDivider: { borderTopWidth: sizes.ruleWidth, borderTopColor: colors.border },
  // Lifted off the page while under the finger, so it is obvious which row moves.
  rowDragging: {
    backgroundColor: colors.surfaceAlt,
    borderTopColor: colors.transparent,
    ...shadows.md,
  },
  handle: {
    width: hitSize.min,
    height: hitSize.min,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  grip: {
    width: 16,
    height: sizes.ruleWidth + 1,
    borderRadius: 1,
    backgroundColor: colors.borderStrong,
  },
  badge: {
    minWidth: 44,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
  },
  // The club abbreviation, in the same face and weight the tracker's club chips use.
  badgeText: { ...typography.statValueSm, fontSize: 19, lineHeight: 21, color: colors.text },
  rowText: { flex: 1, minWidth: 0 },
  rowLabel: { ...typography.body, color: colors.text },
  // Mono: a figure inside a list is data, not a headline (primer §2).
  measured: { ...typography.count, color: colors.textMuted },
  carry: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  carryText: { ...typography.figureLg, color: colors.text },
  carryMissing: { color: colors.borderStrong },
  carryInput: {
    ...typography.figure,
    color: colors.text,
    width: hitSize.chip,
    height: hitSize.min,
    paddingVertical: 0,
    textAlign: 'center',
    backgroundColor: colors.surface,
    borderWidth: sizes.ruleWidth,
    borderColor: colors.border,
    borderRadius: radii.sm,
  },
  carryUnit: { ...typography.count, color: colors.textMuted },
  headerAction: { minHeight: hitSize.min, justifyContent: 'center', paddingHorizontal: spacing.sm },
  headerActionText: { ...typography.bodyStrong, color: colors.text },
  sectionNote: { ...typography.body, color: colors.textMuted, marginBottom: spacing.sm },
  iconButton: {
    width: hitSize.min,
    height: hitSize.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconDisabled: { opacity: 0.25 },
  icon: { ...typography.heading, color: colors.textSecondary },
  removeIcon: { color: colors.danger },
  pressed: { opacity: 0.6 },
  spacer: { height: spacing.xl },
  emptyBag: { padding: spacing.xl, alignItems: 'center', gap: spacing.md },
  emptyText: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
  chipScroll: { maxHeight: 320 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    minHeight: hitSize.min,
    justifyContent: 'center',
  },
  chipText: { ...typography.captionStrong, color: colors.text },
});
