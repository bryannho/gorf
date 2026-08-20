import { StyleSheet, View } from 'react-native';

import { spacing } from '../../theme';
import { TextField } from '../TextField';

type ProximityFieldProps = {
  value: number | null;
  onChange: (feet: number | null) => void;
  label?: string;
};

/**
 * Optional proximity in feet (§7). Lives behind "Add detail" precisely because it
 * needs a keypad, which normal entry never does. Blank stays `null` — an unmeasured
 * proximity is missing data, not zero feet (CLAUDE.md principle 3), and the stats
 * layer reports its own observation count for exactly this reason.
 */
export function ProximityField({ value, onChange, label = 'Proximity (ft)' }: ProximityFieldProps) {
  return (
    <View style={styles.wrap}>
      <TextField
        label={label}
        value={value === null ? '' : String(value)}
        onChangeText={(text) => {
          const digits = text.replace(/[^0-9]/g, '');
          onChange(digits === '' ? null : Math.min(Number(digits), 999));
        }}
        keyboardType="number-pad"
        placeholder="—"
        maxLength={3}
        returnKeyType="done"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
});
