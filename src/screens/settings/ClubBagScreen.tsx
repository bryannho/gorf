import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { DragList } from '../../components/DragList';
import { ErrorText } from '../../components/ErrorText';
import { LoadingView } from '../../components/LoadingView';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { useClubBag } from '../../hooks/useClubBag';
import { CLUBS, CLUB_LONG_LABELS, CLUB_LABELS, type Club } from '../../types/domain';
import { colors, hitSize, radii, shadows, sizes, spacing, typography } from '../../theme';

export function ClubBagScreen() {
  const { clubs, loading, error, add, remove, reorder, reset } = useClubBag();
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

  if (loading) return <LoadingView label="Loading your bag" />;

  return (
    <Screen scroll scrollEnabled={!dragging}>
      {/* The sentence sits below the rule, not in its right-hand slot: that slot
          takes a count, and prose belongs under the block it explains (primer §5.3). */}
      <SectionHeader title="Your bag" subtitle={`${clubs.length} clubs`} />
      <Text style={styles.sectionNote}>
        Drag a club by its handle to reorder. This order is the order the picker shows
        during a round.
      </Text>
      <ErrorText message={error} />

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
                <Text style={styles.rowLabel} numberOfLines={1}>
                  {entry.label ?? CLUB_LONG_LABELS[entry.club]}
                </Text>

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
  rowLabel: { ...typography.body, color: colors.text, flex: 1 },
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
