import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { fetchRounds } from '../api/rounds';
import { useFilters, } from '../hooks/useFilters';
import { TIME_WINDOW_LABELS, type TimeWindow } from '../contexts/FilterContext';
import { colors, hitSize, radii, sizes, spacing, typography } from '../theme';
import { Button } from './Button';

const WINDOWS: TimeWindow[] = ['LAST_1', 'LAST_5', 'LAST_10', 'LAST_20', 'ALL'];

type CourseOption = { id: string; name: string };
type TeeOption = { id: string; name: string };

/**
 * The shared analytics filter row (§24). Sits at the top of all four stats tabs and
 * reads from `FilterContext`, so a filter set on one tab is still set on the next.
 */
export function FilterBar() {
  const {
    state,
    setWindow,
    setCompareWindow,
    setCourse,
    setTeeSet,
    reset,
    isFiltered,
    compareOptions,
  } = useFilters();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [teeSets, setTeeSets] = useState<TeeOption[]>([]);

  // Only courses the golfer has actually played can appear in their stats, so the
  // options come from their rounds rather than the whole course table.
  useEffect(() => {
    let cancelled = false;
    fetchRounds(200)
      .then((rounds) => {
        if (cancelled) return;
        const byCourse = new Map<string, string>();
        const byTee = new Map<string, { name: string; courseId: string | null }>();
        for (const round of rounds) {
          if (round.courseId) byCourse.set(round.courseId, round.courseName);
          if (round.teeSetId) {
            byTee.set(round.teeSetId, { name: round.teeSetName, courseId: round.courseId });
          }
        }
        setCourses([...byCourse].map(([id, name]) => ({ id, name })));
        setTeeSets(
          [...byTee]
            .filter(([, tee]) => !state.courseId || tee.courseId === state.courseId)
            .map(([id, tee]) => ({ id, name: tee.name })),
        );
      })
      .catch(() => {
        // Filters are a refinement, not a requirement — a failure here leaves the
        // time-window chips fully usable.
      });
    return () => {
      cancelled = true;
    };
  }, [state.courseId]);

  const courseLabel = useMemo(() => {
    if (!state.courseId) return 'All courses';
    return courses.find((c) => c.id === state.courseId)?.name ?? 'Course';
  }, [state.courseId, courses]);

  const teeLabel = useMemo(() => {
    if (!state.teeSetId) return 'All tees';
    return teeSets.find((t) => t.id === state.teeSetId)?.name ?? 'Tees';
  }, [state.teeSetId, teeSets]);

  const compareChipLabel =
    state.compareWindow === null
      ? 'Compare'
      : `vs ${TIME_WINDOW_LABELS[state.compareWindow]}`;

  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {WINDOWS.map((window) => {
          const selected = state.window === window;
          return (
            <Pressable
              key={window}
              onPress={() => setWindow(window)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              style={[styles.chip, selected && styles.chipSelected]}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                {TIME_WINDOW_LABELS[window]}
              </Text>
            </Pressable>
          );
        })}

        {/* Sits with the window chips, not after the course filters: it changes
            which window you are reading, so it belongs to that group — and putting
            it last buried it off the end of a row that already overflows. */}
        <Pressable
          onPress={() => setCompareOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={
            state.compareWindow === null
              ? 'Compare against another window'
              : `Comparing against ${TIME_WINDOW_LABELS[state.compareWindow]}`
          }
          style={[
            styles.chip,
            state.compareWindow === null ? styles.chipCompare : styles.chipSelected,
          ]}
        >
          <Text
            style={[
              styles.chipText,
              state.compareWindow === null ? styles.chipCompareText : styles.chipTextSelected,
            ]}
            numberOfLines={1}
          >
            {compareChipLabel}
          </Text>
        </Pressable>

        <View style={styles.divider} />

        <Pressable
          onPress={() => setPickerOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`Filter by course: ${courseLabel}`}
          style={[styles.chip, state.courseId !== null && styles.chipSelected]}
        >
          <Text
            style={[styles.chipText, state.courseId !== null && styles.chipTextSelected]}
            numberOfLines={1}
          >
            {courseLabel}
          </Text>
        </Pressable>

        {state.courseId !== null ? (
          <Pressable
            onPress={() => setPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Filter by tee set: ${teeLabel}`}
            style={[styles.chip, state.teeSetId !== null && styles.chipSelected]}
          >
            <Text
              style={[styles.chipText, state.teeSetId !== null && styles.chipTextSelected]}
              numberOfLines={1}
            >
              {teeLabel}
            </Text>
          </Pressable>
        ) : null}

        {isFiltered ? (
          <Pressable onPress={reset} accessibilityRole="button" style={styles.clear}>
            <Text style={styles.clearText}>Clear</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <Modal
        visible={pickerOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setPickerOpen(false)}
      >
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>Course</Text>
          <ScrollView style={styles.sheetList}>
            <SheetRow
              label="All courses"
              selected={state.courseId === null}
              onPress={() => setCourse(null)}
            />
            {courses.map((course) => (
              <SheetRow
                key={course.id}
                label={course.name}
                selected={state.courseId === course.id}
                onPress={() => setCourse(course.id)}
              />
            ))}
          </ScrollView>

          {state.courseId !== null ? (
            <>
              <Text style={styles.sheetTitle}>Tee set</Text>
              <ScrollView style={styles.sheetList}>
                <SheetRow
                  label="All tees"
                  selected={state.teeSetId === null}
                  onPress={() => setTeeSet(null)}
                />
                {teeSets.map((tee) => (
                  <SheetRow
                    key={tee.id}
                    label={tee.name}
                    selected={state.teeSetId === tee.id}
                    onPress={() => setTeeSet(tee.id)}
                  />
                ))}
              </ScrollView>
            </>
          ) : null}

          <Button title="Done" onPress={() => setPickerOpen(false)} fullWidth />
        </View>
      </Modal>

      <Modal
        visible={compareOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setCompareOpen(false)}
      >
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>Compare against</Text>
          <Text style={styles.sheetNote}>
            Every figure gains the change between {TIME_WINDOW_LABELS[state.window].toLowerCase()}{' '}
            and the window you pick. A wider baseline contains the narrower one, so it reads as
            recent form against your longer record rather than as two separate stretches. Course
            and tee filters apply to both sides.
          </Text>
          <ScrollView style={styles.sheetList}>
            <SheetRow
              label="No comparison"
              selected={state.compareWindow === null}
              onPress={() => {
                setCompareWindow(null);
                setCompareOpen(false);
              }}
            />
            {compareOptions.map((window) => (
              <SheetRow
                key={window}
                label={TIME_WINDOW_LABELS[window]}
                selected={state.compareWindow === window}
                onPress={() => {
                  setCompareWindow(window);
                  setCompareOpen(false);
                }}
              />
            ))}
          </ScrollView>

          <Button title="Done" onPress={() => setCompareOpen(false)} fullWidth />
        </View>
      </Modal>
    </View>
  );
}

function SheetRow({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.sheetRow, pressed && styles.sheetRowPressed]}
    >
      <Text style={[styles.sheetRowText, selected && styles.sheetRowTextSelected]} numberOfLines={1}>
        {label}
      </Text>
      {selected ? <Text style={styles.check}>✓</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.background,
  },
  row: { gap: spacing.xs, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  chip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceAlt,
    justifyContent: 'center',
    minHeight: hitSize.min,
    maxWidth: 180,
  },
  // Selected reads ink, not green. Green on the filter row would sit inches from a
  // green bar meaning "good" and the two would start borrowing each other's meaning
  // (ui-primer §2).
  chipSelected: { backgroundColor: colors.text },
  chipText: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  chipTextSelected: { color: colors.textInverse },
  // The comparison chip is a dashed outline rather than a filled chip: it modifies
  // the window rather than being one.
  chipCompare: {
    backgroundColor: colors.transparent,
    borderWidth: sizes.ruleWidth,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
  },
  chipCompareText: { color: colors.textMuted },
  divider: { width: sizes.ruleWidth, backgroundColor: colors.border, marginHorizontal: spacing.xs },
  clear: { justifyContent: 'center', paddingHorizontal: spacing.sm, minHeight: hitSize.min },
  clearText: { ...typography.label, color: colors.danger, textTransform: 'uppercase' },
  sheet: { flex: 1, padding: spacing.lg, gap: spacing.md, backgroundColor: colors.background },
  sheetTitle: { ...typography.eyebrow, color: colors.text, textTransform: 'uppercase' },
  sheetNote: { ...typography.body, color: colors.textSecondary },
  sheetList: { flexGrow: 0, maxHeight: 260 },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    minHeight: hitSize.min,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  sheetRowPressed: { opacity: 0.6 },
  sheetRowText: { ...typography.itemTitle, color: colors.text, flex: 1 },
  sheetRowTextSelected: { color: colors.good },
  check: { ...typography.figure, color: colors.good },
});
