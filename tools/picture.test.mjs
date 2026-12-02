// SPDX-License-Identifier: GPL-2.0-or-later
// Tests of the title page's picture (tools/picture.mjs): what the C64 shows keeps to what a multicolour bitmap
// can show, stays close to the browser game's picture, and unpacks to the layout the title page expects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BACKGROUND, CREDIT_COLOUR, CREDIT_ROW, HEIGHT, LINE_COLOURS, LINE_ROW, STASH128, TEXT_ROW, TOP, WIDTH, bitmap, colours,
  credit, difficulty, layout, line, readPng, text, title128,
} from './picture.mjs';
import { logo128 } from './logo128.mjs';
import { pack, unpack } from './pack.mjs';

const png = readPng(readFileSync(new URL('../assets/title-sunset.png', import.meta.url)));
const source = colours(png);
const { koala, shown, changed } = bitmap(text(colours(png)));

test('each 4 x 8 cell shows the background and at most three colours of its own, as the bitmap says', () => {
  for (let row = 0; row < 25; row++) {
    for (let col = 0; col < 40; col++) {
      const cell = row * 40 + col;
      const choices = [BACKGROUND, koala[8000 + cell] >> 4, koala[8000 + cell] & 15, koala[9000 + cell]];
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 4; x++) {
          const bits = (koala[cell * 8 + y] >> (6 - 2 * x)) & 3;
          assert.equal(shown[(row * 8 + y) * WIDTH + col * 4 + x], choices[bits], `cell ${col}, ${row}`);
        }
      }
    }
  }
});

test('the picture is the browser game\'s, 10 lines down, with no more than 5 % of its pixels in another colour', () => {
  assert.deepEqual([png.width, png.height], [320, 180]);
  let differ = 0;
  for (let y = 0; y < TEXT_ROW * 8; y++) for (let x = 0; x < WIDTH; x++) if (shown[y * WIDTH + x] !== source[y * WIDTH + x]) differ++;
  assert.ok(differ <= 0.05 * WIDTH * 180, `${differ} pixels differ`);
  assert.ok(changed >= differ);
  for (let y = 0; y < TOP; y++) for (let x = 0; x < WIDTH; x++) assert.equal(shown[y * WIDTH + x], BACKGROUND, 'black above');
});

test('PRESS FIRE ... is in the last row, in colour 1 of its cells (which the title page blinks), and nothing else is', () => {
  let lit = 0;
  for (let y = TEXT_ROW * 8; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const k = shown[y * WIDTH + x];
      assert.ok(k === BACKGROUND || k === 1, 'white on black');
      if (k) {
        lit++;
        const cell = TEXT_ROW * 40 + (x >> 2);
        assert.equal(koala[8000 + cell] >> 4, 1, 'in colour 1');
        assert.equal((koala[cell * 8 + y - TEXT_ROW * 8] >> (6 - 2 * (x & 3))) & 3, 1);
      }
    }
  }
  assert.ok(lit > 300, `the text is there (${lit} pixels)`);
});

test('the title page tune\'s title and copyright are in the first row, in light grey on black, and only there', () => {
  const tune = readFileSync(new URL('../music/sunset.txt', import.meta.url), 'utf8');
  const credited = bitmap(credit(text(colours(png)), tune)).shown;
  let lit = 0;
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    const y = Math.floor(i / WIDTH);
    if (y >= CREDIT_ROW * 8 && y < CREDIT_ROW * 8 + 8) {
      assert.ok(credited[i] === BACKGROUND || credited[i] === CREDIT_COLOUR, 'light grey on black');
      if (credited[i]) lit++;
    } else assert.equal(credited[i], shown[i], `nothing else changes (line ${y})`);
  }
  assert.ok(lit > 200, `the credit is there (${lit} pixels)`);
});

test('packed, it unpacks to the screen at $c000, colour memory\'s at $c3e8 and the bitmap at $e000', () => {
  const out = Buffer.from(unpack(pack(layout(koala))));
  assert.equal(out.length, 0x2000 + 8000);
  assert.ok(out.subarray(0, 1000).equals(koala.subarray(8000, 9000)), 'screen');
  assert.ok(out.subarray(1000, 2000).equals(koala.subarray(9000, 10000)), 'colour memory');
  assert.ok(out.subarray(0x2000).equals(koala.subarray(0, 8000)), 'bitmap');
});

// Sleazeburg128's title page (title128): its top row takes turns, the difficulty's line and the tune's credit,
// which the title page copies in from the stash after colour memory (src/title-page.asm, show_row).
const tune = readFileSync(new URL('../music/sunset.txt', import.meta.url), 'utf8');
const made = title128(png, tune);

test('Sleazeburg128: the difficulty\'s line fits the top row, and says CLASSIC or MODERN, and PRESS D', () => {
  assert.equal(line(0), 'DIFFICULTY: CLASSIC - PRESS D');
  assert.equal(line(1), 'DIFFICULTY: MODERN - PRESS D');
  assert.deepEqual(LINE_COLOURS, [12, 7], "classic's grey, modern's yellow (the design's)");
  for (const d of [0, 1]) {
    const pixels = difficulty(new Uint8Array(WIDTH * HEIGHT), d);
    let lit = 0, left = WIDTH, right = -1;
    for (let i = 0; i < WIDTH * HEIGHT; i++) {
      if (!pixels[i]) continue;
      const y = Math.floor(i / WIDTH), x = i % WIDTH;
      assert.ok(y >= LINE_ROW * 8 && y < LINE_ROW * 8 + 8, 'in the top row');
      assert.equal(pixels[i], LINE_COLOURS[d]);
      lit++;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    assert.ok(lit > 150, `${line(d)}: ${lit} pixels`);
    assert.ok(Math.abs(left - (WIDTH - 1 - right)) <= 1, `in the middle (${left} to ${right})`);
  }
});

test('Sleazeburg128\'s picture: 128\'s, with classic\'s line on top, and only the top row differs from the C64\'s credited one', () => {
  const credited = bitmap(credit(text(logo128(colours(png), WIDTH, TOP)), tune)).shown;
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const at = y * WIDTH + x, k = made.picture.shown[at];
      if (y < 8) assert.ok(k === BACKGROUND || k === LINE_COLOURS[0], `line ${y}: the line, grey on black`);
      else assert.equal(k, credited[at], `line ${y}: as before`);
    }
  }
});

test('Sleazeburg128\'s three top rows: in colour 1 of their cells alone, so the title page sets only that colour', () => {
  assert.equal(made.rows.length, 3);
  assert.ok(made.rows[0].equals(made.picture.koala.subarray(LINE_ROW * 320, LINE_ROW * 320 + 320)), "the picture's, classic's line");
  const colour1 = [LINE_COLOURS[0], LINE_COLOURS[1], CREDIT_COLOUR];
  made.rows.forEach((row, n) => {
    assert.equal(row.length, 320);
    let lit = 0;
    for (const byte of row) for (let x = 0; x < 4; x++) {
      const bits = (byte >> (6 - 2 * x)) & 3;
      assert.ok(bits === 0 || bits === 1, `row ${n}: only the background and colour 1`);
      if (bits) lit++;
    }
    assert.ok(lit > 150, `row ${n} has its text (${lit} pixels)`);
    // What it shows with colour 1 set: its text alone, as drawn.
    const pixels = new Uint8Array(WIDTH * HEIGHT);
    if (n < 2) difficulty(pixels, n);
    else credit(pixels, tune);
    for (let y = 0; y < 8; y++) for (let x = 0; x < WIDTH; x++) {
      const bits = (row[(x >> 2) * 8 + y] >> (6 - 2 * (x & 3))) & 3;
      assert.equal(bits ? colour1[n] : BACKGROUND, pixels[(LINE_ROW * 8 + y) * WIDTH + x], `row ${n}, x ${x} line ${y}`);
    }
  });
  assert.ok(!made.rows[0].equals(made.rows[1]) && !made.rows[1].equals(made.rows[2]), 'three different rows');
  for (let col = 0; col < 40; col++) {
    const ink = made.picture.koala[8000 + LINE_ROW * 40 + col] >> 4;
    assert.ok(ink === BACKGROUND || ink === LINE_COLOURS[0], `cell ${col}: grey to start, or nothing drawn`);
  }
});

test('Sleazeburg128\'s, packed: the bitmap at $c000, screen at $e000, colour memory at $e3e8, the rows at $e800', () => {
  const out = Buffer.from(unpack(made.bin));
  const { koala } = made.picture;
  assert.equal(out.length, STASH128 + 3 * 320);
  assert.equal(0xc000 + STASH128, 0xe800);
  assert.ok(0xc000 + out.length <= 0xfe00, 'below the mover (src/c128.asm, COPY_AT)');
  assert.ok(out.subarray(0, 8000).equals(koala.subarray(0, 8000)), 'bitmap');
  assert.ok(out.subarray(0x2000, 0x2000 + 1000).equals(koala.subarray(8000, 9000)), 'screen');
  assert.ok(out.subarray(0x2000 + 1000, 0x2000 + 2000).equals(koala.subarray(9000, 10000)), 'colour memory');
  assert.ok(out.subarray(STASH128).equals(Buffer.concat(made.rows)), 'the rows');
});
