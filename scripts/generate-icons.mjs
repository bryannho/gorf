#!/usr/bin/env node
/**
 * Generates every app-icon asset from one definition — the **Yardage Book** mark
 * (ui-primer.md §2): the 3×3 approach matrix, ink ground, the centre cell on the
 * green in fairway, and short-left in bunker ochre.
 *
 *   node scripts/generate-icons.mjs
 *
 * Everything is drawn from `src/theme.ts` values and plain geometry, so any size
 * regenerates exactly rather than being resampled. No dependencies: PNGs are
 * encoded here on Node's built-in zlib, because the one rasteriser in the tree
 * (`pngjs`) is a transitive dep we don't control.
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// ── Palette — src/theme.ts. Content on the ink ground uses the `*Lite` ramp,
//    which is what the base ramp is too dark for (ui-primer §4.1).
const INK = '#14211C';        // palette.ink        — the board, and our ground
const INK2 = '#3D4B44';       // palette.ink2       — the zones not in play
const FAIRWAY_LITE = '#3FA87C'; // palette.fairwayLite — on the green
const SAND_LITE = '#CE9A33';    // palette.sandLite    — short-left, the dominant miss

const BASE_ALPHA = 0.85;      // ink2 over ink, so the matrix reads without competing

/**
 * The mark, in fractions of the canvas. `grid` is how much of the canvas the 3×3
 * occupies; cell and gutter derive from it at the same 54:9 ratio the app uses.
 */
const TILES = [
  // row, col, colour, alpha
  ...[[0,0],[0,1],[0,2],[1,0],[1,2],[2,1],[2,2]].map(([r,c]) => [r, c, INK2, BASE_ALPHA]),
  [1, 1, FAIRWAY_LITE, 1],   // on the green
  [2, 0, SAND_LITE, 1],      // short-left
];

const hex = h => [parseInt(h.slice(1,3),16), parseInt(h.slice(3,5),16), parseInt(h.slice(5,7),16)];

/** Shapes are rounded rects; a point test plus supersampling gives clean edges. */
const inRounded = (px, py, x, y, w, h, r) => {
  if (px < x || py < y || px > x + w || py > y + h) return false;
  if (r <= 0) return true;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  const dx = px - cx, dy = py - cy;
  return dx * dx + dy * dy <= r * r;
};

/**
 * @param size        output edge, px
 * @param grid        fraction of the canvas the 3×3 occupies
 * @param ground      background hex, or null for transparent
 * @param cornerRadius fraction of size — 0 for a full-bleed square
 * @param mono        draw white-on-transparent, tone carried by alpha (Android themed icons)
 * @param alpha       emit an alpha channel; iOS rejects an app icon that has one
 * @param flatten     pre-composite the semi-transparent zone tiles against this colour, so a
 *                    layer drawn on transparency does not depend on what sits behind it
 */
function render({ size, grid, ground, cornerRadius = 0, mono = false, alpha = true, flatten = null }) {
  const SS = 4, inv = 1 / (SS * SS);
  const g = grid * size;
  const cell = g * (54 / 180), gap = g * (9 / 180), rad = g * (8 / 180);
  const o = (size - g) / 2;
  const at = i => o + i * (cell + gap);
  const groundRGB = ground ? hex(ground) : null;
  const groundR = cornerRadius * size;

  const flatRGB = flatten ? hex(flatten) : null;
  const shapes = TILES.map(([row, col, color, a]) => {
    let rgb = mono ? [255, 255, 255] : hex(color);
    let out = mono ? (a === 1 ? 1 : 0.45) : a;
    if (flatRGB && !mono && out < 1) {
      rgb = rgb.map((v, i) => Math.round(v * out + flatRGB[i] * (1 - out)));
      out = 1;
    }
    return { x: at(col), y: at(row), w: cell, h: cell, r: rad, rgb, a: out };
  });

  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let R = 0, G = 0, B = 0, A = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const fx = x + (sx + 0.5) / SS, fy = y + (sy + 0.5) / SS;
        let r = 0, g2 = 0, b = 0, a = 0;
        if (groundRGB && inRounded(fx, fy, 0, 0, size, size, groundR)) {
          [r, g2, b] = groundRGB; a = 1;
        }
        for (const s of shapes) {
          if (!inRounded(fx, fy, s.x, s.y, s.w, s.h, s.r)) continue;
          const na = s.a + a * (1 - s.a);
          r  = (s.rgb[0] * s.a + r  * a * (1 - s.a)) / na;
          g2 = (s.rgb[1] * s.a + g2 * a * (1 - s.a)) / na;
          b  = (s.rgb[2] * s.a + b  * a * (1 - s.a)) / na;
          a = na;
        }
        R += r * a; G += g2 * a; B += b * a; A += a;
      }
      A *= inv;
      const i = (y * size + x) * 4;
      px[i]     = A > 0 ? Math.round(Math.min(255, R * inv / A)) : 0;
      px[i + 1] = A > 0 ? Math.round(Math.min(255, G * inv / A)) : 0;
      px[i + 2] = A > 0 ? Math.round(Math.min(255, B * inv / A)) : 0;
      px[i + 3] = Math.round(A * 255);
    }
  }
  return encodePNG(px, size, size, alpha);
}

// ── Minimal PNG encoder (8-bit, RGB or RGBA, no interlace).
const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
const crc32 = buf => {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
function encodePNG(rgba, w, h, alpha) {
  const ch = alpha ? 4 : 3;
  const raw = Buffer.alloc(h * (1 + w * ch));
  for (let y = 0; y < h; y++) {
    const o = y * (1 + w * ch);
    raw[o] = 0; // filter: none
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4, d = o + 1 + x * ch;
      raw[d] = rgba[s]; raw[d + 1] = rgba[s + 1]; raw[d + 2] = rgba[s + 2];
      if (alpha) raw[d + 3] = rgba[s + 3];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = alpha ? 6 : 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ── The assets app.json actually references.
const OUT = [
  // iOS / store. Full-bleed square, no radius (the platform masks it) and NO alpha
  // channel — App Store Connect rejects an icon that carries one.
  ['assets/icon.png', { size: 1024, grid: 0.703, ground: INK, alpha: false }],

  // Android adaptive. The foreground is cropped to a circle on some launchers, so
  // the mark shrinks until its diagonal fits the 66% safe zone.
  ['assets/android-icon-background.png', { size: 1024, grid: 0.703, ground: INK, alpha: false }],
  ['assets/android-icon-foreground.png', { size: 1024, grid: 0.469, ground: null, flatten: INK }],
  ['assets/android-icon-monochrome.png', { size: 1024, grid: 0.469, ground: null, mono: true }],

  // Splash. Sits on `splash.backgroundColor`, so the mark ships without a ground.
  ['assets/splash-icon.png', { size: 1024, grid: 0.40, ground: null, flatten: INK }],

  // Web. Never masked, so it carries its own rounded corner.
  ['assets/favicon.png', { size: 256, grid: 0.703, ground: INK, cornerRadius: 0.2237 }],

  // Reference render for design/, at preview corner radius.
  ['design/icons/the-miss.png', { size: 512, grid: 0.703, ground: INK, cornerRadius: 0.2237 }],
];

// The android background layer is a flat field, not the mark.
const FLAT = new Set(['assets/android-icon-background.png']);

for (const [rel, opts] of OUT) {
  const png = FLAT.has(rel)
    ? render({ ...opts, grid: 0 })
    : render(opts);
  const abs = join(ROOT, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, png);
  console.log(`${rel}  ${opts.size}×${opts.size}  ${(png.length / 1024).toFixed(1)} kB`);
}
