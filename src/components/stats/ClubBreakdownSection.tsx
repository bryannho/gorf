import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors, hitSize, radii, spacing, typography } from '../../theme';
import { CLUB_LONG_LABELS, type Club } from '../../types/domain';
import { Button } from '../Button';
import { SectionHeader } from '../SectionHeader';

type ClubBreakdownSectionProps<T> = {
  title: string;
  /** Ordered by the RPC — busiest club first, which is the useful default. */
  items: T[];
  clubOf: (item: T) => Club;
  renderCard: (item: T) => ReactNode;
  /** Shown in place of everything when no club data exists at all. */
  empty: ReactNode;
  /** Trails the club name in the picker row, e.g. "12 drives". */
  countLabel?: (item: T) => string;
};

/**
 * The club breakdown on the Driving and Approach tabs (§19, §20).
 *
 * A card per club buries the interesting one under a scroll: a golfer with a full
 * bag gets ten near-identical blocks and reads none of them. So the default is one
 * club at a time, chosen from a dropdown, with "Show all" for the sweep across the
 * whole bag when comparison *is* the point.
 *
 * Both tabs share this so the two breakdowns behave identically — picking a club on
 * Driving and then finding a different interaction on Approach is the kind of seam
 * that makes the stats views read as separate apps.
 */
export function ClubBreakdownSection<T>({
  title,
  items,
  clubOf,
  renderCard,
  empty,
  countLabel,
}: ClubBreakdownSectionProps<T>) {
  const [showAll, setShowAll] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedClub, setSelectedClub] = useState<Club | null>(null);

  const clubs = useMemo(() => items.map(clubOf), [items, clubOf]);

  // The selection is a club, not an index, so it survives the list re-ordering when
  // a filter changes. When the chosen club drops out of the filtered set entirely,
  // fall back to the busiest one rather than rendering nothing.
  useEffect(() => {
    const busiest = clubs[0] ?? null;
    if (busiest === null) {
      if (selectedClub !== null) setSelectedClub(null);
      return;
    }
    if (selectedClub === null || !clubs.includes(selectedClub)) {
      setSelectedClub(busiest);
    }
  }, [clubs, selectedClub]);

  const selected = items.find((item) => clubOf(item) === selectedClub) ?? items[0];

  if (!selected) {
    return (
      <View style={styles.section}>
        <SectionHeader title={title} />
        {empty}
      </View>
    );
  }

  const selectedClubValue = clubOf(selected);
  // One club is the whole bag: a dropdown and a "show all" would both be no-ops.
  const multiple = items.length > 1;

  return (
    <View style={styles.section}>
      <SectionHeader
        title={title}
        subtitle={showAll ? 'Busiest club first' : 'One club at a time'}
        actionLabel={multiple ? (showAll ? 'Collapse all' : `Show all ${items.length}`) : undefined}
        onAction={() => setShowAll((prev) => !prev)}
      />

      {showAll ? (
        <View style={styles.list}>{items.map((item) => <View key={clubOf(item)}>{renderCard(item)}</View>)}</View>
      ) : (
        <>
          {multiple ? (
            <Pressable
              onPress={() => setPickerOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`Club: ${CLUB_LONG_LABELS[selectedClubValue]}. Tap to choose another.`}
              style={({ pressed }) => [styles.dropdown, pressed && styles.dropdownPressed]}
            >
              <Text style={styles.dropdownLabel} numberOfLines={1}>
                {CLUB_LONG_LABELS[selectedClubValue]}
              </Text>
              <Text style={styles.chevron}>▾</Text>
            </Pressable>
          ) : null}
          {renderCard(selected)}
        </>
      )}

      <Modal
        visible={pickerOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setPickerOpen(false)}
      >
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>Club</Text>
          <ScrollView>
            {items.map((item) => {
              const club = clubOf(item);
              const isSelected = club === selectedClubValue;
              return (
                <Pressable
                  key={club}
                  onPress={() => {
                    setSelectedClub(club);
                    setPickerOpen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  style={({ pressed }) => [styles.sheetRow, pressed && styles.sheetRowPressed]}
                >
                  <Text
                    style={[styles.sheetRowText, isSelected && styles.sheetRowTextSelected]}
                    numberOfLines={1}
                  >
                    {CLUB_LONG_LABELS[club]}
                  </Text>
                  {countLabel ? <Text style={styles.sheetRowCount}>{countLabel(item)}</Text> : null}
                  {isSelected ? <Text style={styles.check}>✓</Text> : null}
                </Pressable>
              );
            })}
          </ScrollView>
          <Button title="Done" onPress={() => setPickerOpen(false)} fullWidth />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl },
  list: { gap: spacing.sm },
  dropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: hitSize.min,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  dropdownPressed: { opacity: 0.7 },
  dropdownLabel: { ...typography.bodyStrong, color: colors.text, flex: 1 },
  chevron: { ...typography.body, color: colors.textSecondary },
  sheet: { flex: 1, padding: spacing.lg, gap: spacing.md, backgroundColor: colors.background },
  sheetTitle: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    minHeight: hitSize.min,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  sheetRowPressed: { opacity: 0.6 },
  sheetRowText: { ...typography.body, color: colors.text, flex: 1 },
  sheetRowTextSelected: { color: colors.primary },
  sheetRowCount: { ...typography.caption, color: colors.textMuted },
  check: { ...typography.bodyStrong, color: colors.primary },
});
