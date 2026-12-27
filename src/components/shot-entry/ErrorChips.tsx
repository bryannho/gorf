import { StyleSheet, View } from 'react-native';

import { spacing } from '../../theme';
import { ToggleChip } from './ToggleChip';

type Errors = { decisionError: boolean; executionError: boolean };

/**
 * Decision and execution error on one shot. Only while "What cost you?" is off in
 * Settings: that question asks the same thing once, at the end of the hole.
 */
export function ErrorChips({ errors, onChange }: { errors: Errors; onChange: (next: Partial<Errors>) => void }) {
  return (
    <View style={styles.chips}>
      <ToggleChip
        label="Decision error"
        value={errors.decisionError}
        invertTone
        onChange={(decisionError) => onChange({ decisionError })}
      />
      <ToggleChip
        label="Execution error"
        value={errors.executionError}
        invertTone
        onChange={(executionError) => onChange({ executionError })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
