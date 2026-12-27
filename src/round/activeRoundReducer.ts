import type { GreenCentre } from '../geo/courseGeometry';
import type { HoleTracking, MissReason, Shot, StartPosition } from '../types/domain';
import { asksReason } from './scoring';
import { afterAdd, afterDelete, afterInsert, afterUndo, afterUpdate, placeShots } from './starts';
import type { ActiveRound, LocalHole, Starts, SyncState } from './types';

export type ActiveRoundAction =
  | { type: 'HYDRATE'; round: ActiveRound | null }
  | { type: 'START'; round: ActiveRound }
  | { type: 'SET_CURRENT_HOLE'; holeNumber: number }
  | { type: 'ADD_SHOT'; holeNumber: number; shot: Shot }
  | { type: 'UPDATE_SHOT'; holeNumber: number; shotId: string; shot: Shot }
  | { type: 'DELETE_SHOT'; holeNumber: number; shotId: string }
  | { type: 'UNDO_SHOT'; holeNumber: number }
  | { type: 'INSERT_SHOT'; holeNumber: number; index: number; shot: Shot }
  | { type: 'SET_TRACKING_MODE'; holeNumber: number; mode: HoleTracking }
  | { type: 'SET_QUICK_SCORE'; holeNumber: number; score: number | null; putts: number | null }
  | { type: 'MARK_SYNC'; holeNumbers: number[]; sync: SyncState; resetAttempts?: boolean }
  /** Snapshot green centres from course data. Fills only holes that have none. */
  | { type: 'SET_GREEN_CENTRES'; centres: Record<number, GreenCentre> }
  | {
      type: 'MARK_GREEN';
      holeNumber: number;
      mark: { id: string; lat: number; lng: number; accuracyM: number };
    }
  | { type: 'GREEN_MARK_SYNCED'; holeNumber: number; markId: string }
  /** Where shot `startNumber` was played from; null takes it back. */
  | { type: 'SET_START'; holeNumber: number; startNumber: number; position: StartPosition | null }
  | { type: 'SET_MISS_REASON'; holeNumber: number; reason: MissReason }
  | { type: 'SET_GROUP'; groupId: string | null }
  | { type: 'CLEAR' };

/**
 * The whole in-round state machine. Pure: no I/O, no Date.now() outside the
 * timestamp helper, so it is trivially unit-testable and safe to replay.
 *
 * Two invariants hold after every action:
 *   1. `hole.shots[i].shotNumber === i + 1`
 *   2. any hole whose shots or mode changed is marked PENDING
 */
export function activeRoundReducer(
  state: ActiveRound | null,
  action: ActiveRoundAction,
): ActiveRound | null {
  switch (action.type) {
    case 'HYDRATE':
      return action.round;

    case 'START':
      return action.round;

    case 'CLEAR':
      return null;

    default:
      break;
  }

  if (!state) return state;

  switch (action.type) {
    case 'SET_CURRENT_HOLE': {
      if (!state.holes[action.holeNumber]) return state;
      if (state.currentHole === action.holeNumber) return state;
      return touch({ ...state, currentHole: action.holeNumber });
    }

    case 'ADD_SHOT':
      return withShots(
        state,
        action.holeNumber,
        (shots) => [...shots, action.shot],
        (starts, shots) => afterAdd(starts, shots, action.shot),
      );

    case 'INSERT_SHOT':
      return withShots(
        state,
        action.holeNumber,
        (shots) => {
          const index = clamp(action.index, 0, shots.length);
          return [...shots.slice(0, index), action.shot, ...shots.slice(index)];
        },
        (starts, shots) => afterInsert(starts, shots, clamp(action.index, 0, shots.length)),
      );

    case 'UPDATE_SHOT':
      return withShots(
        state,
        action.holeNumber,
        (shots) => shots.map((s) => (s.id === action.shotId ? action.shot : s)),
        (starts, shots) => afterUpdate(starts, shots, action.shotId, action.shot),
      );

    case 'DELETE_SHOT':
      return withShots(
        state,
        action.holeNumber,
        (shots) => shots.filter((s) => s.id !== action.shotId),
        (starts, shots) => afterDelete(starts, shots, action.shotId),
      );

    case 'UNDO_SHOT':
      return withShots(state, action.holeNumber, (shots) => shots.slice(0, -1), afterUndo);

    case 'SET_TRACKING_MODE': {
      const hole = state.holes[action.holeNumber];
      if (!hole) return state;
      // Leaving QUICK drops the typed score; leaving FULL keeps shots, so toggling
      // back and forth by accident doesn't destroy a hole's worth of taps.
      const next: LocalHole = {
        ...hole,
        trackingMode: action.mode,
        quickScore: action.mode === 'QUICK' ? hole.quickScore : null,
        quickPutts: action.mode === 'QUICK' ? hole.quickPutts : null,
        sync: 'PENDING',
        syncAttempts: 0,
      };
      return replaceHole(state, next);
    }

    case 'SET_QUICK_SCORE': {
      const hole = state.holes[action.holeNumber];
      if (!hole) return state;
      const next: LocalHole = {
        ...hole,
        trackingMode: 'QUICK',
        quickScore: action.score,
        quickPutts: action.putts,
        sync: 'PENDING',
        syncAttempts: 0,
      };
      return replaceHole(state, next);
    }

    case 'MARK_SYNC': {
      const holes = { ...state.holes };
      let changed = false;
      for (const holeNumber of action.holeNumbers) {
        const hole = holes[holeNumber];
        if (!hole) continue;
        holes[holeNumber] = {
          ...hole,
          sync: action.sync,
          syncAttempts:
            action.resetAttempts || action.sync === 'SYNCED' ? 0 : hole.syncAttempts + 1,
        };
        changed = true;
      }
      // Sync bookkeeping is not a user edit, so it must not bump updatedAt —
      // otherwise every retry rewrites AsyncStorage for no reason.
      return changed ? { ...state, holes } : state;
    }

    case 'SET_GREEN_CENTRES': {
      // Fill, never overwrite: a centre already on the hole is the one this round
      // has been measuring to, and moving it would move the round's numbers (§4).
      // A filled hole goes PENDING so the snapshot reaches `round_holes.green_*`,
      // where the distance metrics read it.
      const holes = { ...state.holes };
      let changed = false;
      for (const [key, centre] of Object.entries(action.centres)) {
        const hole = holes[Number(key)];
        if (!hole || hole.green) continue;
        holes[hole.holeNumber] = { ...hole, green: centre, sync: 'PENDING', syncAttempts: 0 };
        changed = true;
      }
      return changed ? touch({ ...state, holes }) : state;
    }

    case 'MARK_GREEN': {
      const hole = state.holes[action.holeNumber];
      // Marking is offered only where a hole has no green; a second tap is a no-op
      // rather than a way to drag a centre around mid-round.
      if (!hole || hole.green) return state;
      const { id, lat, lng, accuracyM } = action.mark;
      return replaceHole(state, {
        ...hole,
        green: { lat, lng, source: 'MARK' },
        greenMark: { id, lat, lng, accuracyM, synced: false },
        sync: 'PENDING',
        syncAttempts: 0,
      });
    }

    case 'GREEN_MARK_SYNCED': {
      const hole = state.holes[action.holeNumber];
      if (!hole?.greenMark || hole.greenMark.id !== action.markId || hole.greenMark.synced) return state;
      // Bookkeeping, like MARK_SYNC: no updatedAt bump.
      return {
        ...state,
        holes: { ...state.holes, [hole.holeNumber]: { ...hole, greenMark: { ...hole.greenMark, synced: true } } },
      };
    }

    case 'SET_START': {
      const hole = state.holes[action.holeNumber];
      if (!hole) return state;
      const { startNumber, position } = action;
      const starts: Starts = { ...hole.starts };
      // A tee the golfer placed is not overruled by one the phone noticed.
      const current = starts[startNumber];
      if (position?.source === 'TEE' && current && current.source !== 'TEE') return state;
      if (position) starts[startNumber] = position;
      else delete starts[startNumber];

      const shots = placeShots(hole.shots, starts);
      // Marks waiting for their shots are the phone's business; the server hears once
      // there is a shot to hang one on.
      const moved = shots.some((s, i) => s !== hole.shots[i]);
      return replaceHole(state, {
        ...hole,
        starts,
        shots,
        ...(moved ? { sync: 'PENDING' as const, syncAttempts: 0 } : {}),
      });
    }

    case 'SET_MISS_REASON': {
      const hole = state.holes[action.holeNumber];
      if (!hole || !asksReason(hole)) return state;
      return replaceHole(state, { ...hole, missReason: action.reason, sync: 'PENDING', syncAttempts: 0 });
    }

    case 'SET_GROUP': {
      // Membership is server state echoed locally so the tracker knows to show the
      // standings line; no hole changes, so nothing is marked for sync.
      if ((state.meta.groupId ?? null) === action.groupId) return state;
      return touch({ ...state, meta: { ...state.meta, groupId: action.groupId } });
    }

    default:
      return state;
  }
}

/** Green marks the server has not acknowledged yet, in play order. */
export function unsyncedGreenMarks(round: ActiveRound): { holeNumber: number; id: string; lat: number; lng: number; accuracyM: number }[] {
  return Object.values(round.holes)
    .filter((h) => h.greenMark && !h.greenMark.synced)
    .sort((a, b) => a.holeNumber - b.holeNumber)
    .map((h) => {
      const m = h.greenMark as NonNullable<LocalHole['greenMark']>;
      return { holeNumber: h.holeNumber, id: m.id, lat: m.lat, lng: m.lng, accuracyM: m.accuracyM };
    });
}

// --- helpers -----------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function touch(state: ActiveRound): ActiveRound {
  return { ...state, updatedAt: new Date().toISOString() };
}

function replaceHole(state: ActiveRound, hole: LocalHole): ActiveRound {
  return touch({ ...state, holes: { ...state.holes, [hole.holeNumber]: hole } });
}

/** Applies a shot-list transform, renumbers, and marks the hole dirty (§3.3 G). */
function withShots(
  state: ActiveRound,
  holeNumber: number,
  transform: (shots: Shot[]) => Shot[],
  /** What the same edit does to where the shots were played from (`starts.ts`). */
  moveStarts: (starts: Starts, shotsBefore: Shot[]) => Starts,
): ActiveRound {
  const hole = state.holes[holeNumber];
  if (!hole) return state;

  const starts = moveStarts(hole.starts ?? {}, hole.shots);
  const shots = placeShots(renumber(transform(hole.shots)), starts);

  const next: LocalHole = {
    ...hole,
    starts,
    // Adding a shot to a QUICK hole means the golfer changed their mind about it.
    trackingMode: hole.trackingMode === 'FULL' ? 'FULL' : shots.length > 0 ? 'FULL' : hole.trackingMode,
    quickScore: shots.length > 0 ? null : hole.quickScore,
    quickPutts: shots.length > 0 ? null : hole.quickPutts,
    shots,
    sync: 'PENDING',
    syncAttempts: 0,
  };
  // An answer is about a finished hole. Undo the putt and the question is open again.
  return replaceHole(state, asksReason(next) ? next : { ...next, missReason: null });
}

/** Invariant 1: shot numbers are a dense 1..n sequence in array order. */
export function renumber(shots: Shot[]): Shot[] {
  return shots.map((shot, index) =>
    shot.shotNumber === index + 1 ? shot : { ...shot, shotNumber: index + 1 },
  );
}

/** Holes with unsynced local edits, in play order. */
export function pendingHoleNumbers(round: ActiveRound): number[] {
  return Object.values(round.holes)
    .filter((h) => h.sync === 'PENDING')
    .map((h) => h.holeNumber)
    .sort((a, b) => a - b);
}

export function failedHoleNumbers(round: ActiveRound): number[] {
  return Object.values(round.holes)
    .filter((h) => h.sync === 'FAILED')
    .map((h) => h.holeNumber)
    .sort((a, b) => a - b);
}
