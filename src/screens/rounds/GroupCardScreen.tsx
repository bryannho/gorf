import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { GroupCardView } from '../../components/GroupCardView';
import { Screen } from '../../components/Screen';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useAuth } from '../../hooks/useAuth';
import type { RoundsStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<RoundsStackParamList, 'GroupCard'>;

/** A group round's card, opened from Round Detail — live if anyone is still playing. */
export function GroupCardScreen({ route }: Props) {
  const { user } = useAuth();
  const { round } = useActiveRound();
  const local = round && round.meta.groupId === route.params.groupId ? round : null;

  return (
    <Screen scroll>
      <GroupCardView groupId={route.params.groupId} round={local} myUserId={user?.id ?? null} />
    </Screen>
  );
}
