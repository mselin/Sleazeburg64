// SPDX-License-Identifier: GPL-2.0-or-later
// The title picture, as the C64 shows it: a multicolour bitmap made from the browser game's picture.
//
//   node tools/picture.mjs assets/title-sunset.png build/title.bin [preview.png] [TEXT] [c128] [tune.txt]
//
// TEXT in place of PRESS FIRE TO COMMIT CRIMES: the loader's picture says LOADING (src/loader.asm). c128:
// Sleazeburg128's, with 128 on the plaque for 64 (tools/logo128.mjs) and laid out for it (layout). An empty preview,
// TEXT or c128 is none, or the usual. tune.txt: the tune that plays with the picture (tools/tune.mjs), credited in the
// top character row, which is black (credit). For Sleazeburg128 that row takes turns: the difficulty's line, then the
// credit (title128).
//
// The browser game's picture (mselin/gta-c64, assets/title-sunset.png) is 320 x 180 in the 16 C64 colours,
// its pixels two wide: a multicolour bitmap's pixels, but with no care for what a character cell may hold.
// Here it goes 10 lines down a 160 x 200 bitmap, black above and below, and each 4 x 8 cell keeps black (the
// background, shared by them all) and the three colours it uses most; a pixel in any other colour takes the
// nearest of those four. Under it, in the last character row, PRESS FIRE TO COMMIT CRIMES in white, in the
// font (tools/font.mjs) with its pixels two wide: colour 1 of those cells, which the title screen blinks.
//
// Out, packed (tools/pack.mjs): the picture as it goes from $c000, which src/title-page.asm unpacks it to and shows.
//
// So a picture goes through these, and they come in this order after main: colours reads it, 160 x 200 numbers from 0
// to 15; text and what calls it write on it; bitmap makes it what the video chip can show; layout puts that where it
// goes. title128 does all of it for Sleazeburg128. At the end are the PNG files, read and written. The end-to-end
// tests make the same pictures with these, to compare with the screen.
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';
import { FONT } from './font.mjs';
import { logo128 } from './logo128.mjs';
import { pack } from './pack.mjs';
import { parseTune } from './tune.mjs';

function main([source, out, preview, words, machine, tune]) {
  const png = readPng(readFileSync(source)), tuneText = tune && readFileSync(tune, 'utf8');
  // (Sleazeburg128's always has a tune, and no other words.)
  const { picture, bin } = machine === 'c128' ? title128(png, tuneText) : title64(png, words || TEXT, tuneText);
  writeFileSync(out, bin);
  if (preview) writeFileSync(preview, previewPng(picture.shown));
  const changed = `${picture.changed} of ${WIDTH * HEIGHT} pixels took another colour to fit their cell`;
  console.log(`${out}: ${bin.length} bytes packed; ${changed}`);
}

function title64(png, words, tuneText) {
  const pixels = text(colours(png), words);
  if (tuneText) credit(pixels, tuneText);
  const picture = bitmap(pixels);
  return { picture, bin: Buffer.from(pack(layout(picture.koala))) };
}

/** What the C64 shows, each pixel two wide, as a PNG file to look at. */
function previewPng(shown) {
  const rgb = Buffer.alloc(WIDTH * 2 * HEIGHT * 3);
  for (let i = 0; i < WIDTH * HEIGHT; i++) for (const half of [0, 1]) rgb.set(PALETTE[shown[i]], (i * 2 + half) * 3);
  return writePng(WIDTH * 2, HEIGHT, rgb);
}

// ---------- the picture's colours ----------

/** The C64's colours (as the browser game has them: specs/design.md there). */
export const PALETTE = [
  '000000', 'ffffff', '68372b', '70a4b2', '6f3d86', '588d43', '352879', 'b8c76f',
  '6f4f25', '433900', '9a6759', '444444', '6c6c6c', '9ad284', '6c5eb5', '959595',
].map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)));
export const WIDTH = 160, HEIGHT = 200, BACKGROUND = 0;
export const TOP = 10; // the line the browser game's picture starts on

/**
 * The picture's colours, 160 x 200 (0-15 each), from the browser game's PNG: each pixel pair's colour,
 * 10 lines down, black round it.
 */
export function colours(png) {
  if (png.width !== 2 * WIDTH || png.height > HEIGHT - TOP) throw new Error(`expected 320 x at most ${HEIGHT - TOP}`);
  const index = new Map(PALETTE.map((rgb, i) => [rgb.join(), i]));
  const out = new Uint8Array(WIDTH * HEIGHT);
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const k = index.get(png.pixel(2 * x, y).join());
      if (k === undefined) throw new Error(`a colour that is not a C64 one at ${2 * x}, ${y}`);
      out[(y + TOP) * WIDTH + x] = k;
    }
  }
  return out;
}

// ---------- text on it ----------
// In the font, its pixels two wide as the picture's are, in the top character row and the last, which are black.

const TEXT_COLOUR = 1;
const TEXT = 'PRESS FIRE TO COMMIT CRIMES';
export const LOADING = 'LOADING', TEXT_ROW = 24;
export const CREDIT_ROW = 0, CREDIT_COLOUR = 15; // (light grey)
const SPACE = 4; // a space's width in pixels: with a whole glyph's, the text would be wider than the screen

/** `words` written into `pixels` across a character row (the last, unless told), in the middle. */
export function text(pixels, words = TEXT, { row = TEXT_ROW, colour = TEXT_COLOUR, space = SPACE } = {}) {
  const wide = (ch) => (ch === ' ' ? space : columns(ch)[1] - columns(ch)[0] + 1);
  const width = [...words].reduce((w, ch) => w + wide(ch), -1);
  if (width > WIDTH) throw new Error(`the text is wider than the screen (${width} pixels)`);
  let x = (WIDTH - width) >> 1;
  for (const ch of words) {
    if (ch !== ' ') {
      const [first, end] = columns(ch);
      FONT[ch].forEach((bits, y) => {
        const at = (row * 8 + y) * WIDTH + x - first;
        for (let i = first; i < end; i++) if (bits & (16 >> i)) pixels[at + i] = colour;
      });
    }
    x += wide(ch);
  }
  return pixels;
}

const NARROW = new Set([':']); // glyphs as wide as their ink, not five
/** A glyph's columns: [first, past the last] of the five, all five but for the narrow ones. */
function columns(ch) {
  if (!NARROW.has(ch)) return [0, 5];
  const ink = FONT[ch].reduce((a, b) => a | b, 0);
  let first = 0, last = 4;
  while (!(ink & (16 >> first))) first++;
  while (!(ink & (16 >> last))) last--;
  return [first, last + 1];
}

/** The tune that plays with the picture, credited across its top row: SUNSET DRIVE (C) 2026 MSELIN. */
export function credit(pixels, tuneText) {
  const { title, released } = parseTune(tuneText);
  return text(pixels, `${title} (C) ${released}`.toUpperCase(), { row: CREDIT_ROW, colour: CREDIT_COLOUR });
}

// ---------- as a multicolour bitmap ----------

/**
 * The bitmap: { koala (10001 bytes: 8000 of bitmap, 1000 of screen, 1000 of colour memory, and the background),
 * shown (the 160 x 200 colours it shows), changed (pixels that had to take another colour) }.
 */
export function bitmap(pixels) {
  const koala = Buffer.alloc(10001), shown = new Uint8Array(WIDTH * HEIGHT);
  let changed = 0;
  for (let cell = 0; cell < 1000; cell++) {
    const corner = Math.floor(cell / 40) * 8 * WIDTH + (cell % 40) * 4; // its first pixel
    const places = Array.from({ length: 32 }, (_, i) => corner + (i >> 2) * WIDTH + (i & 3));
    const choices = [BACKGROUND, ...mostUsed(places.map((at) => pixels[at]))];
    koala[8000 + cell] = (choices[1] << 4) | choices[2];
    koala[9000 + cell] = choices[3];
    places.forEach((at, i) => {
      const bits = nearest(pixels[at], choices);
      shown[at] = choices[bits];
      if (shown[at] !== pixels[at]) changed++;
      koala[cell * 8 + (i >> 2)] |= bits << (6 - 2 * (i & 3));
    });
  }
  koala[10000] = BACKGROUND;
  return { koala, shown, changed };
}

/**
 * The three colours a cell uses most, but for the background, which it fills up with. Ties go to the lower colour,
 * so that it is always the same.
 */
function mostUsed(cell) {
  const count = new Map();
  for (const k of cell) if (k !== BACKGROUND) count.set(k, (count.get(k) ?? 0) + 1);
  const kept = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 3).map(([k]) => k);
  while (kept.length < 3) kept.push(BACKGROUND);
  return kept;
}

/** Which of the choices is nearest to colour `k`, the first of those as near: itself, if it is one of them. */
const nearest = (k, choices) =>
  choices.reduce((best, c, i) => (distance(k, c) < distance(k, choices[best]) ? i : best), 0);
const distance = (a, b) =>
  PALETTE[a].reduce((sum, v, i) => sum + (v - PALETTE[b][i]) ** 2 * [3, 4, 2][i], 0);

// ---------- where it goes in memory ----------

/**
 * What goes from $c000: 1000 bytes of screen (colours 1 and 2 of each cell, high and low nybble), 1000 of what goes
 * in colour memory (colour 3), nothing up to $e000, then the 8000 bytes of the bitmap. For Sleazeburg128 (c128) the
 * other way round, the bitmap from $c000 and the screen and colour memory from $e000: the bitmap at $e000 would
 * reach $ff00-$ff04, which are the C128's MMU in every memory configuration. Then `stash`, if any, at STASH128.
 */
export function layout(koala, c128 = false, stash = null) {
  const screen = c128 ? 0x2000 : 0, bitmap = c128 ? 0 : 0x2000;
  const out = Buffer.alloc(stash ? STASH128 + stash.length : c128 ? 0x2000 + 2000 : 0x2000 + 8000);
  koala.copy(out, screen, 8000, 9000);
  koala.copy(out, screen + 1000, 9000, 10000);
  koala.copy(out, bitmap, 0, 8000);
  if (stash) out.set(stash, STASH128);
  return out;
}

// ---------- Sleazeburg128's title page ----------
// Its difficulty line (specs/design.md in mselin/gta-c64, "Difficulty") is in the top character row, black above the
// picture: colour 1 of its cells, grey on classic and yellow on modern. With 3-pixel spaces and a narrow colon it fits
// the 160 pixels across. The title page (src/title-page.asm) copies the top row's bitmap from STASH128, where title128
// puts classic's line, modern's and the credit, and sets colour 1 of the row.

const DIFFICULTIES = ['CLASSIC', 'MODERN'], LINE_SPACE = 3;
export const LINE_COLOURS = [12, 7], LINE_ROW = 0;
export const STASH128 = 0x2800; // where in what goes from $c000 the three top rows are, after colour memory: $e800
export const line = (d) => `DIFFICULTY: ${DIFFICULTIES[d]} - PRESS D`;

/**
 * Sleazeburg128's title page: { picture (as `bitmap` gives it: 128 on the plaque, classic's line in the top
 * row, PRESS FIRE ... in the last), rows (the top row's bitmap bytes, 320 each: classic's line, modern's, the
 * credit), bin (all of it laid out and packed, the rows at STASH128) }.
 */
export function title128(png, tuneText) {
  const picture = bitmap(difficulty(text(logo128(colours(png), WIDTH, TOP)), 0));
  const blank = () => new Uint8Array(WIDTH * HEIGHT);
  const rows = [topRow(difficulty(blank(), 0)), topRow(difficulty(blank(), 1)), topRow(credit(blank(), tuneText))];
  return { picture, rows, bin: Buffer.from(pack(layout(picture.koala, true, Buffer.concat(rows)))) };
}

/** The difficulty `d`'s line written into `pixels`. */
export const difficulty = (pixels, d) =>
  text(pixels, line(d), { row: LINE_ROW, colour: LINE_COLOURS[d], space: LINE_SPACE });

/** The top character row's 320 bitmap bytes, alone, as `bitmap` makes them. */
const topRow = (pixels) => Buffer.from(bitmap(pixels).koala.subarray(LINE_ROW * 320, LINE_ROW * 320 + 320));

// ---------- PNG files ----------
// Only as much of the format as the picture needs, so that the tools need no package.

/** An 8-bit RGB or RGBA PNG with no interlace: { width, height, pixel(x, y) → [r, g, b] }. */
export function readPng(bytes) {
  let at = 8, width, height, depth, type, interlace;
  const data = [];
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at), name = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (name === 'IHDR') {
      [width, height] = [body.readUInt32BE(0), body.readUInt32BE(4)];
      [depth, type, interlace] = [body[8], body[9], body[12]];
    }
    if (name === 'IDAT') data.push(body);
    at += 12 + length;
  }
  const channels = { 2: 3, 6: 4 }[type];
  if (depth !== 8 || !channels || interlace) throw new Error('only 8-bit RGB or RGBA PNGs with no interlace');
  const raw = inflateSync(Buffer.concat(data)), stride = width * channels, out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? out[y * stride + i - channels] : 0, b = y ? out[(y - 1) * stride + i] : 0;
      const c = i >= channels && y ? out[(y - 1) * stride + i - channels] : 0;
      const paeth = () => {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      };
      const add = [0, a, b, (a + b) >> 1, paeth()][filter];
      out[y * stride + i] = (line[i] + add) & 255;
    }
  }
  return { width, height, pixel: (x, y) => [...out.subarray(y * stride + x * channels).subarray(0, 3)] };
}

/** An RGB PNG of `rgb` (width x height x 3 bytes), for looking at. */
export function writePng(width, height, rgb) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (name, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length);
    head.write(name, 4, 'latin1');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), body])));
    return Buffer.concat([head, body, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y++) rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/.*\//, ''))) main(process.argv.slice(2));
