import { EmptyState } from '../../components/EmptyState';
import { Screen } from '../../components/Screen';

/** Placeholder — real content lands in Phase 5 (round history). */
export function RoundsListScreen() {
  return (
    <Screen>
      <EmptyState title="Rounds" message="Coming in a later phase." />
    </Screen>
  );
}
