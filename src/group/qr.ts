/**
 * A QR encoder for one job: the group-join link (gps-and-social-spec B3 — "code / QR /
 * link"). Hand-rolled rather than a dependency, and deliberately small because the
 * job is small:
 *
 *   - byte mode only, error correction level M only;
 *   - versions 1–3 only (21–29 modules), which hold up to 42 bytes — `gorf://group/
 *     ABC123` is 19. All three are a single Reed–Solomon block with one alignment
 *     pattern at most, which is where nearly all of a general encoder's complexity
 *     would otherwise go.
 *
 * Anything longer returns null and the screen falls back to the code and the link,
 * which are always shown anyway. The layout follows ISO/IEC 18004; the module
 * placement and format-bit routines track Project Nayuki's reference encoder.
 */

/** Data codewords and error-correction codewords per version, level M (ISO 18004 table 9). */
const CAPACITY: Record<1 | 2 | 3, { data: number; ec: number }> = {
  1: { data: 16, ec: 10 },
  2: { data: 28, ec: 16 },
  3: { data: 44, ec: 26 },
};

export type QrMatrix = {
  size: number;
  /** `modules[y][x]`, true = dark. */
  modules: boolean[][];
};

// --- GF(256) and Reed–Solomon --------------------------------------------------

function gfMultiply(a: number, b: number): number {
  // Russian-peasant multiplication modulo the QR polynomial x^8 + x^4 + x^3 + x^2 + 1.
  let product = 0;
  for (let i = 7; i >= 0; i--) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    product ^= ((b >>> i) & 1) * a;
  }
  return product & 0xff;
}

/** Coefficients of (x - r^0)(x - r^1)…(x - r^(degree-1)), highest power dropped. */
function rsGenerator(degree: number): number[] {
  let result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    const previous = result;
    result = previous.map((coefficient, j) => gfMultiply(coefficient, root) ^ (previous[j + 1] ?? 0));
    root = gfMultiply(root, 0x02);
  }
  return result;
}

function rsRemainder(data: number[], generator: number[]): number[] {
  let result = new Array<number>(generator.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ (result[0] ?? 0);
    const shifted = [...result.slice(1), 0];
    result = shifted.map((value, i) => value ^ gfMultiply(generator[i] ?? 0, factor));
  }
  return result;
}

// --- codewords ---------------------------------------------------------------

function utf8(text: string): number[] {
  const out: number[] = [];
  for (const char of text) {
    const cp = char.codePointAt(0) ?? 0;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return out;
}

function dataCodewords(bytes: number[], capacity: number): number[] {
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4); // byte mode
  push(bytes.length, 8); // character count, 8 bits for versions 1–9
  bytes.forEach((b) => push(b, 8));
  push(0, Math.min(4, capacity * 8 - bits.length)); // terminator
  push(0, (8 - (bits.length % 8)) % 8); // to a byte boundary

  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    out.push(bits.slice(i, i + 8).reduce((acc, bit) => (acc << 1) | bit, 0));
  }
  for (let pad = 0xec; out.length < capacity; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

// --- the matrix --------------------------------------------------------------

/** A square of booleans, flat underneath so an index can never come back undefined. */
class Grid {
  readonly cells: boolean[];
  constructor(readonly size: number) {
    this.cells = new Array<boolean>(size * size).fill(false);
  }
  get(x: number, y: number): boolean {
    return this.cells[y * this.size + x] === true;
  }
  set(x: number, y: number, value: boolean): void {
    this.cells[y * this.size + x] = value;
  }
  rows(): boolean[][] {
    return Array.from({ length: this.size }, (_, y) =>
      this.cells.slice(y * this.size, (y + 1) * this.size),
    );
  }
}

type Canvas = {
  modules: Grid;
  isFunction: Grid;
  /** Draws a function-pattern module: fixed, and skipped by data placement and masking. */
  fn: (x: number, y: number, dark: boolean) => void;
};

function canvas(size: number): Canvas {
  const modules = new Grid(size);
  const isFunction = new Grid(size);
  return {
    modules,
    isFunction,
    fn: (x, y, dark) => {
      modules.set(x, y, dark);
      isFunction.set(x, y, true);
    },
  };
}

function drawFunctionPatterns(version: number, size: number, fn: Canvas['fn']) {
  // Timing patterns.
  for (let i = 0; i < size; i++) {
    fn(6, i, i % 2 === 0);
    fn(i, 6, i % 2 === 0);
  }
  // Finder patterns with their separators.
  const centres: [number, number][] = [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ];
  for (const [cx, cy] of centres) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        fn(x, y, d !== 2 && d !== 4);
      }
    }
  }
  // Versions 2–3 have one alignment pattern, centred at (size - 7, size - 7).
  if (version >= 2) {
    const c = size - 7;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        fn(c + dx, c + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  // Reserve the format areas now (redrawn for real per mask) and the dark module.
  drawFormatBits(0, size, fn);
}

function drawFormatBits(mask: number, size: number, fn: Canvas['fn']) {
  const data = (0b00 << 3) | mask; // level M is 00
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i: number) => ((bits >>> i) & 1) !== 0;

  for (let i = 0; i <= 5; i++) fn(8, i, bit(i));
  fn(8, 7, bit(6));
  fn(8, 8, bit(7));
  fn(7, 8, bit(8));
  for (let i = 9; i < 15; i++) fn(14 - i, 8, bit(i));

  for (let i = 0; i < 8; i++) fn(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) fn(8, size - 15 + i, bit(i));
  fn(8, size - 8, true);
}

function drawCodewords(codewords: number[], size: number, { modules, isFunction }: Canvas) {
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // skip the vertical timing column
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFunction.get(x, y) && i < codewords.length * 8) {
          modules.set(x, y, (((codewords[i >>> 3] ?? 0) >>> (7 - (i & 7))) & 1) !== 0);
          i++;
        }
      }
    }
  }
}

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function applyMask(mask: number, size: number, { modules, isFunction }: Canvas) {
  const test = MASKS[mask];
  if (!test) throw new Error(`QR mask must be 0–7, got ${mask}`);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!isFunction.get(x, y) && test(x, y)) modules.set(x, y, !modules.get(x, y));
    }
  }
}

/**
 * The standard four penalty rules (ISO 18004 §8.8.2), used only to pick among the
 * eight masks. Any mask decodes; a low score just scans faster in poor light.
 */
function penalty(grid: Grid): number {
  const size = grid.size;
  let score = 0;
  const lines: boolean[][] = [];
  for (let i = 0; i < size; i++) {
    lines.push(Array.from({ length: size }, (_, k) => grid.get(k, i)));
    lines.push(Array.from({ length: size }, (_, k) => grid.get(i, k)));
  }
  for (const line of lines) {
    // N1: runs of five or more of one colour.
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    // N3: a finder-like 1:1:3:1:1 with four light modules on one side.
    const text = line.map((d) => (d ? '1' : '0')).join('');
    for (const pattern of ['10111010000', '00001011101']) {
      for (let at = text.indexOf(pattern); at !== -1; at = text.indexOf(pattern, at + 1)) score += 40;
    }
  }
  // N2: 2×2 blocks of one colour.
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = grid.get(x, y);
      if (c === grid.get(x + 1, y) && c === grid.get(x, y + 1) && c === grid.get(x + 1, y + 1)) score += 3;
    }
  }
  // N4: how far the dark share strays from half.
  const dark = grid.cells.filter(Boolean).length;
  score += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
  return score;
}

/**
 * Encodes `text`, or returns null when it needs more than version 3 holds. Pass
 * `mask` to force one (tests do); otherwise the lowest-penalty mask is chosen.
 */
export function encodeQr(text: string, options: { mask?: number } = {}): QrMatrix | null {
  const bytes = utf8(text);
  const version = ([1, 2, 3] as const).find((v) => bytes.length <= CAPACITY[v].data - 2);
  if (version === undefined) return null;

  const { data, ec } = CAPACITY[version];
  const codewords = dataCodewords(bytes, data);
  const all = codewords.concat(rsRemainder(codewords, rsGenerator(ec)));
  const size = 17 + 4 * version;

  const build = (mask: number): Grid => {
    const c = canvas(size);
    drawFunctionPatterns(version, size, c.fn);
    drawCodewords(all, size, c);
    applyMask(mask, size, c);
    drawFormatBits(mask, size, c.fn);
    return c.modules;
  };

  if (options.mask !== undefined) return { size, modules: build(options.mask).rows() };

  let best = build(0);
  let bestScore = penalty(best);
  for (let mask = 1; mask < 8; mask++) {
    const candidate = build(mask);
    const score = penalty(candidate);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return { size, modules: best.rows() };
}

/** Reads the mask back out of the format bits — used by the tests to cross-check. */
export function readMask(matrix: QrMatrix): number {
  const dark = (x: number, y: number) => matrix.modules[y]?.[x] === true;
  let bits = 0;
  for (let i = 0; i <= 5; i++) bits |= (dark(8, i) ? 1 : 0) << i;
  bits |= (dark(8, 7) ? 1 : 0) << 6;
  bits |= (dark(8, 8) ? 1 : 0) << 7;
  bits |= (dark(7, 8) ? 1 : 0) << 8;
  for (let i = 9; i < 15; i++) bits |= (dark(14 - i, 8) ? 1 : 0) << i;
  return ((bits ^ 0x5412) >>> 10) & 0b111;
}
