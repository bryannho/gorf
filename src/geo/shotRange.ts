import { CLUBS, type Club } from '../types/domain';

/** How far the golfer hits it, in metres, as the hole map needs it. */
export type ShotRange = {
  /** Where a tee shot is suggested, and how close a green has to be to go for it. */
  tee: { carryM: number; reachM: number };
  /** The same from anywhere else, where the longest club is the one after driver. */
  fairway: { carryM: number; reachM: number };
};

const YARD_M = 0.9144;
/** Stock distances, for a club whose carry hasn't been entered. */
const STOCK_CARRY = 230;
const STOCK_REACH = 250;

const range = (carry: number, reach: number) => ({ carryM: carry * YARD_M, reachM: reach * YARD_M });

export const STOCK_RANGE: ShotRange = {
  tee: range(STOCK_CARRY, STOCK_REACH),
  fairway: range(STOCK_CARRY, STOCK_REACH),
};

type BagClub = { club: Club; carryYards: number | null };

/**
 * The longest club after the driver: the 3 wood, or the 5 wood if that's what is carried.
 * By entered carry once the first of them has one, since a 2 hybrid can go past
 * a 7 wood. Until then by the usual order of clubs, or a bag with only its wedge filled in
 * would make the wedge the longest.
 */
export function longestAfterDriver<T extends BagClub>(bag: T[]): T | null {
  const others = bag
    .filter((c) => c.club !== 'DRIVER' && c.club !== 'PUTTER')
    .sort((a, b) => CLUBS.indexOf(a.club) - CLUBS.indexOf(b.club));
  const first = others[0];
  if (!first || first.carryYards === null) return first ?? null;
  return others.reduce((best, c) => ((c.carryYards ?? 0) > (best.carryYards ?? 0) ? c : best), first);
}

/**
 * What the golfer can reach, from the carries in their bag. A carry that's missing falls
 * back to the stock distance, held in line with the one that isn't: a driver never
 * shorter than the 3 wood, nor a 3 wood longer than the driver.
 */
export function shotRange(bag: BagClub[]): ShotRange {
  const long = longestAfterDriver(bag)?.carryYards ?? null;
  const driver = bag.find((c) => c.club === 'DRIVER');
  const drive = driver?.carryYards ?? null;

  const fairway =
    long !== null
      ? range(long, long)
      : range(Math.min(STOCK_CARRY, drive ?? Infinity), Math.min(STOCK_REACH, drive ?? Infinity));
  if (drive !== null) return { tee: range(drive, drive), fairway };
  // No driver in the bag at all: the tee shot is the next club down.
  if (!driver && bag.length > 0) return { tee: fairway, fairway };
  return { tee: range(Math.max(STOCK_CARRY, long ?? 0), Math.max(STOCK_REACH, long ?? 0)), fairway };
}
