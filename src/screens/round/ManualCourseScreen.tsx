import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { createManualCourse, type ManualHoleInput } from '../../api/courses';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorText } from '../../components/ErrorText';
import { Screen } from '../../components/Screen';
import { SectionHeader } from '../../components/SectionHeader';
import { TextField } from '../../components/TextField';
import { describeError } from '../../lib/errors';
import type { RoundStackParamList } from '../../navigation/types';
import { colors, hitSize, radii, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<RoundStackParamList, 'ManualCourse'>;

const PARS = [3, 4, 5] as const;

type HoleDraft = { par: number; yardage: string };

function initialHoles(count: number): HoleDraft[] {
  return Array.from({ length: count }, () => ({ par: 4, yardage: '' }));
}

/**
 * The §4 coverage-gap fallback: name, tee, and 9 or 18 pars. Yardage is optional —
 * a par-only card still produces correct scoring and approach stats.
 */
export function ManualCourseScreen({ navigation }: Props) {
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [teeName, setTeeName] = useState('');
  const [holeCount, setHoleCount] = useState<9 | 18>(18);
  const [holes, setHoles] = useState<HoleDraft[]>(() => initialHoles(18));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const totalPar = holes.reduce((sum, h) => sum + h.par, 0);
  const canSubmit = name.trim().length > 0 && !busy;

  function changeHoleCount(next: 9 | 18) {
    setHoleCount(next);
    setHoles((prev) =>
      next > prev.length
        ? [...prev, ...initialHoles(next - prev.length)]
        : prev.slice(0, next),
    );
  }

  function setPar(index: number, par: number) {
    setHoles((prev) => prev.map((h, i) => (i === index ? { ...h, par } : h)));
  }

  function setYardage(index: number, yardage: string) {
    setHoles((prev) =>
      prev.map((h, i) => (i === index ? { ...h, yardage: yardage.replace(/[^0-9]/g, '') } : h)),
    );
  }

  async function onSubmit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const payload: ManualHoleInput[] = holes.map((h, index) => ({
        hole_number: index + 1,
        par: h.par,
        yardage: h.yardage === '' ? null : Number(h.yardage),
        handicap: null,
      }));
      const courseId = await createManualCourse({
        name,
        city,
        state,
        teeSetName: teeName.trim() === '' ? 'Default' : teeName,
        holes: payload,
      });
      navigation.replace('TeeSetSelect', { courseId });
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen scroll>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <SectionHeader
          title="Enter a course"
          subtitle="Only the name and the pars are required — yardage can wait."
        />

        <Card style={styles.card}>
          <TextField label="Course name" value={name} onChangeText={setName} autoCapitalize="words" />
          <View style={styles.row}>
            <View style={styles.flex}>
              <TextField label="City" value={city} onChangeText={setCity} autoCapitalize="words" />
            </View>
            <View style={styles.stateField}>
              <TextField label="State" value={state} onChangeText={setState} autoCapitalize="characters" maxLength={3} />
            </View>
          </View>
          <TextField
            label="Tee set"
            value={teeName}
            onChangeText={setTeeName}
            placeholder="White"
            autoCapitalize="words"
          />
        </Card>

        <View style={styles.spacer} />
        <SectionHeader title="Holes" subtitle={`Par ${totalPar}`} />

        <View style={styles.segment}>
          {([18, 9] as const).map((count) => (
            <Pressable
              key={count}
              onPress={() => changeHoleCount(count)}
              accessibilityRole="button"
              accessibilityState={{ selected: holeCount === count }}
              style={[styles.segmentButton, holeCount === count && styles.segmentActive]}
            >
              <Text style={[styles.segmentText, holeCount === count && styles.segmentTextActive]}>
                {count} holes
              </Text>
            </Pressable>
          ))}
        </View>

        <Card padded={false} style={styles.holeCard}>
          {holes.map((hole, index) => (
            <View key={index} style={[styles.holeRow, index > 0 && styles.holeDivider]}>
              <Text style={styles.holeNumber}>{index + 1}</Text>
              <View style={styles.parGroup}>
                {PARS.map((par) => (
                  <Pressable
                    key={par}
                    onPress={() => setPar(index, par)}
                    accessibilityRole="button"
                    accessibilityLabel={`Hole ${index + 1} par ${par}`}
                    accessibilityState={{ selected: hole.par === par }}
                    style={[styles.parChip, hole.par === par && styles.parChipActive]}
                  >
                    <Text style={[styles.parText, hole.par === par && styles.parTextActive]}>{par}</Text>
                  </Pressable>
                ))}
              </View>
              <TextField
                value={hole.yardage}
                onChangeText={(v) => setYardage(index, v)}
                keyboardType="number-pad"
                placeholder="yds"
                style={styles.yardageInput}
                accessibilityLabel={`Hole ${index + 1} yardage`}
              />
            </View>
          ))}
        </Card>

        <View style={styles.spacer} />
        <ErrorText message={error} />
        <Button title="Save course" onPress={onSubmit} disabled={!canSubmit} loading={busy} fullWidth />
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.md },
  flex: { flex: 1 },
  stateField: { width: 96 },
  spacer: { height: spacing.xl },
  segment: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  segmentButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    minHeight: hitSize.min,
  },
  segmentActive: { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder },
  segmentText: { ...typography.bodyStrong, color: colors.textSecondary },
  segmentTextActive: { color: colors.primary },
  holeCard: {},
  holeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  holeDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  holeNumber: { ...typography.bodyStrong, color: colors.textSecondary, width: 24 },
  parGroup: { flexDirection: 'row', gap: spacing.xs },
  parChip: {
    width: hitSize.min,
    height: hitSize.min,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceAlt,
  },
  parChipActive: { backgroundColor: colors.primary },
  parText: { ...typography.bodyStrong, color: colors.textSecondary },
  parTextActive: { color: colors.textOnPrimary },
  yardageInput: { flex: 1, textAlign: 'center' },
});
