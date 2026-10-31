import { encodeQr, readMask } from '../qr';

/**
 * The golden matrix was produced by an independent encoder (toqr, which ships inside
 * the Expo CLI) for the same text at level M, and matched this one module for module
 * once forced onto the same mask. Masks 0–7 were cross-checked the same way for
 * versions 1, 2 and 3 when the encoder was written.
 */
const GOLDEN_ABC123 = [
  '1111111001010010001111111',
  '1000001000001101101000001',
  '1011101011100001001011101',
  '1011101011011101101011101',
  '1011101010111010001011101',
  '1000001011110101101000001',
  '1111111010101010101111111',
  '0000000010101010000000000',
  '1011111001110001001111100',
  '0110010110101101100101010',
  '1001011111001111010011111',
  '1010010101011100010000010',
  '0111101101001011011111110',
  '1111100111000001110100000',
  '1001011100111001111111111',
  '1010110000010011011101010',
  '1000011000110001111110111',
  '0000000011001111100011100',
  '1111111000000111101011111',
  '1000001010001100100011010',
  '1011101011101011111111101',
  '1011101011100000111010111',
  '1011101010111000110100101',
  '1000001000010011101111001',
  '1111111010110001001111111',
];

function rows(text: string, mask?: number): string[] {
  const qr = encodeQr(text, mask === undefined ? {} : { mask });
  if (!qr) throw new Error('expected a code');
  return qr.modules.map((row) => row.map((dark) => (dark ? '1' : '0')).join(''));
}

describe('encodeQr', () => {
  it('matches an independent encoder for a group link', () => {
    expect(rows('gorf://group/ABC123', 2)).toEqual(GOLDEN_ABC123);
  });

  it('picks the smallest version that fits', () => {
    expect(encodeQr('a'.repeat(14))?.size).toBe(21);
    expect(encodeQr('a'.repeat(15))?.size).toBe(25);
    expect(encodeQr('a'.repeat(26))?.size).toBe(25);
    expect(encodeQr('a'.repeat(27))?.size).toBe(29);
    expect(encodeQr('a'.repeat(42))?.size).toBe(29);
  });

  it('returns null rather than a broken code when the text is too long', () => {
    expect(encodeQr('a'.repeat(43))).toBeNull();
  });

  it('writes the mask it chose into the format bits', () => {
    for (let mask = 0; mask < 8; mask++) {
      const qr = encodeQr('gorf://group/Z9X8Y7', { mask });
      expect(qr && readMask(qr)).toBe(mask);
    }
  });

  it('draws all three finder patterns', () => {
    const r = rows('HELLO');
    const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
    finder.forEach((line, i) => {
      expect(r[i]?.slice(0, 7)).toBe(line);
      expect(r[i]?.slice(-7)).toBe(line);
      expect(r[r.length - 7 + i]?.slice(0, 7)).toBe(line);
    });
  });
});
