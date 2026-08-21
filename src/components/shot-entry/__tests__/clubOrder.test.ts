import { shortGameClubOrder } from '../clubOrder';
import type { Club } from '../../../types/domain';

describe('shortGameClubOrder', () => {
  it('puts the putter and the wedges at the front of the row', () => {
    const bag: Club[] = ['DRIVER', 'WOOD_3', 'IRON_7', 'PW', 'WEDGE_54', 'WEDGE_60', 'PUTTER'];

    expect(shortGameClubOrder(bag)).toEqual([
      'PUTTER',
      'WEDGE_60',
      'WEDGE_54',
      'PW',
      'IRON_7',
      'WOOD_3',
      'DRIVER',
    ]);
  });

  it('mirrors whatever order the golfer arranged their bag in', () => {
    const bag: Club[] = ['WEDGE_60', 'DRIVER', 'IRON_7'];

    expect(shortGameClubOrder(bag)).toEqual(['IRON_7', 'DRIVER', 'WEDGE_60']);
  });

  it('leaves the caller their own array', () => {
    const bag: Club[] = ['DRIVER', 'PUTTER'];
    shortGameClubOrder(bag);

    expect(bag).toEqual(['DRIVER', 'PUTTER']);
  });

  it('survives an empty bag', () => {
    expect(shortGameClubOrder([])).toEqual([]);
  });
});
