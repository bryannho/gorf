import { useCallback } from 'react';

import { createGroup, joinGroup, leaveGroup } from '../api/groups';
import { useActiveRound } from './useActiveRound';

/**
 * Starting, joining and leaving a group for the round in progress.
 *
 * Membership lives on the server (a trigger refuses any other way of writing it);
 * the round's local meta only echoes the group id, so the tracker knows to draw the
 * standings line without a network read.
 */
export function useGroupActions() {
  const { dispatch } = useActiveRound();

  const start = useCallback(
    async (roundId: string) => {
      const { groupId } = await createGroup(roundId);
      dispatch({ type: 'SET_GROUP', groupId });
      return groupId;
    },
    [dispatch],
  );

  const join = useCallback(
    async (roundId: string, code: string) => {
      const groupId = await joinGroup(roundId, code);
      dispatch({ type: 'SET_GROUP', groupId });
      return groupId;
    },
    [dispatch],
  );

  const leave = useCallback(
    async (roundId: string) => {
      await leaveGroup(roundId);
      dispatch({ type: 'SET_GROUP', groupId: null });
    },
    [dispatch],
  );

  return { start, join, leave };
}
