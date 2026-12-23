import type { OsmElement } from '../matching';
import { decodeTile, elementsNear, encodeTile, tileKeysAround, tileKeysFor } from '../tiles';

const line = (...points: [number, number][]) => points.map(([lat, lon]) => ({ lat, lon }));

const green: OsmElement = {
  type: 'way',
  id: 1,
  tags: { golf: 'green' },
  geometry: line([34.1702628, -118.4972459], [34.1703001, -118.4971], [34.1701, -118.49715], [34.1702628, -118.4972459]),
};
const pin: OsmElement = { type: 'node', id: 2, tags: { golf: 'pin' }, lat: 34.17, lon: -118.4970001 };
const fairway: OsmElement = {
  type: 'relation',
  id: 3,
  tags: { golf: 'fairway' },
  members: [
    { type: 'way', ref: 30, role: 'outer', geometry: line([34.171, -118.498], [34.172, -118.498], [34.172, -118.497]) },
    { type: 'way', ref: 31, role: 'inner', geometry: line([34.1712, -118.4979], [34.1713, -118.4979], [34.1713, -118.4978]) },
  ],
};

describe('the tile format', () => {
  it('gives back exactly what went in, to the last digit OSM keeps', () => {
    expect(decodeTile(encodeTile([green, pin, fairway]))).toEqual([green, pin, fairway]);
  });

  it('drops points the extract had no location for', () => {
    const holed: OsmElement = { ...green, geometry: [null, ...(green.geometry ?? [])] };
    expect(decodeTile(encodeTile([holed]))).toEqual([green]);
  });
});

describe('tile keys', () => {
  it('rounds down on both sides of zero', () => {
    expect(tileKeysFor(pin)).toEqual(['341_-1185']);
  });

  it('puts an element on a border in both squares', () => {
    const across: OsmElement = { ...green, geometry: line([34.19, -118.45], [34.21, -118.45]) };
    expect(tileKeysFor(across)).toEqual(['341_-1185', '342_-1185']);
  });

  it('finds the one square around a course, or all four at a corner', () => {
    expect(tileKeysAround({ lat: 34.15, lng: -118.45 }, 2000)).toEqual(['341_-1185']);
    expect(tileKeysAround({ lat: 34.2, lng: -118.4 }, 2000)).toHaveLength(4);
  });

  it('reaches every square an element in range is filed under', () => {
    const center = { lat: 34.19, lng: -118.41 };
    const justInside: OsmElement = { ...pin, lat: 34.19 + 1999 / 111_195, lon: -118.41 };
    expect(elementsNear([justInside], center, 2000)).toHaveLength(1);
    expect(tileKeysAround(center, 2000)).toEqual(expect.arrayContaining(tileKeysFor(justInside)));
  });
});

describe('elementsNear', () => {
  const center = { lat: 34.17, lng: -118.497 };

  it('returns an element filed in two squares once', () => {
    expect(elementsNear([green, pin, fairway, green], center, 2000)).toEqual([green, pin, fairway]);
  });

  it('keeps a line that passes close by with both ends far away, as Overpass does', () => {
    const passing: OsmElement = { ...green, geometry: line([34.17, -118.55], [34.17, -118.44]) };
    expect(elementsNear([passing], center, 2000)).toEqual([passing]);
  });

  it('leaves out what is beyond the radius', () => {
    const far: OsmElement = { ...pin, lat: 34.17 + 2100 / 111_195, lon: -118.497 };
    expect(elementsNear([far], center, 2000)).toEqual([]);
  });
});
