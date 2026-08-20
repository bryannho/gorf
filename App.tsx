import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing, typography } from './src/theme';

export default function App() {
  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <Text style={styles.title}>gorf</Text>
      <Text style={styles.subtitle}>Phase 0 — scaffolding</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryDark,
    gap: spacing.sm,
  },
  title: { ...typography.display, color: colors.textInverse },
  subtitle: { ...typography.body, color: colors.primaryBorder },
});
