// SPDX-License-Identifier: GPL-2.0-or-later
// Tests of Sleazeburg128's logo (tools/logo128.mjs): 128 on the plaque, drawn as the digits say, the stripes
// shortened but whole, nothing else in the picture changed, and the C64's cells able to show it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TOP, WIDTH, bitmap, colours, readPng, text } from './picture.mjs';
import { DIGITS, logo128 } from './logo128.mjs';

const png = readPng(readFileSync(new URL('../assets/title-sunset.png', import.meta.url)));
const before = colours(png), after = logo128(colours(png));
const at = (x, y) => (y + TOP) * WIDTH + x; // x, y in the browser game's picture
const PLAQUE = { left: 38, right: 108, top: 123, bottom: 152 }; // its inside, where 64 and the stripes are
const inside = (x, y) => x >= PLAQUE.left && x <= PLAQUE.right && y >= PLAQUE.top && y <= PLAQUE.bottom;
const BLUE = 6;

test('each digit has a line for each of the 29 the 64 has, all as wide', () => {
  for (const [digit, rows] of Object.entries(DIGITS)) {
    assert.equal(rows.length, 29, digit);
    for (const row of rows) assert.equal(row.length, rows[0].length, `${digit}: ${row}`);
  }
});

test('nothing outside the plaque\'s inside changes', () => {
  for (let y = -TOP; y < 190; y++) {
    for (let x = 0; x < WIDTH; x++) if (!inside(x, y)) assert.equal(after[at(x, y)], before[at(x, y)], `${x}, ${y}`);
  }
});

test('1, 2 and 8 are drawn there, two black columns apart, with only black or their dark blue shadow round them', () => {
  // Where each digit starts: the columns with anything lit on the line under the digits' first, between the stripes.
  const lit = (x) => [...Array(29).keys()].some((i) => after[at(x, PLAQUE.top + i)] !== 0 && after[at(x, PLAQUE.top + i)] !== BLUE);
  const widths = [1, 2, 8].map((d) => DIGITS[d][0].length), wide = widths.reduce((a, b) => a + b + 2, -2);
  let x0 = 73 - (wide >> 1);
  assert.ok(!lit(x0 - 1) && !lit(x0 - 2), 'black left of the 1');
  for (const [k, digit] of [1, 2, 8].entries()) {
    DIGITS[digit].forEach((row, i) => {
      for (let x = 0; x < row.length; x++) {
        const k = after[at(x0 + x, PLAQUE.top + i)];
        if (row[x] === '#') assert.ok(k !== 0 && k !== BLUE, `${digit}: ${x}, ${i} is lit`);
        else assert.ok(k === 0 || k === BLUE, `${digit}: ${x}, ${i} is black or shadow`);
      }
    });
    x0 += widths[k];
    if (k < 2) assert.ok(!lit(x0) && !lit(x0 + 1), `black after the ${digit}`);
    x0 += 2;
  }
  assert.ok(!lit(x0 - 2) && !lit(x0 - 1), 'black right of the 8');
});

test('the stripes are 64\'s, with columns gone from their middles and both ends kept', () => {
  // 64's stripes are x 39-57 and 92-107: 128 takes x 53-92, so 7 columns go from the left ones and 3 from the right.
  for (let y = PLAQUE.top; y <= PLAQUE.bottom; y++) {
    const line = (pixels, from, to) => Array.from({ length: to - from + 1 }, (_, i) => pixels[at(from + i, y)]);
    assert.deepEqual(line(after, 38, 43), line(before, 38, 43), `the left stripes' outer end, line ${y}`);
    assert.deepEqual(line(after, 44, 50), line(before, 51, 57), `their inner end, line ${y}`);
    assert.deepEqual(line(after, 95, 100), line(before, 92, 97), `the right stripes' inner end, line ${y}`);
    assert.deepEqual(line(after, 101, 108), line(before, 101, 108), `their outer end, line ${y}`);
  }
});

test('the C64 shows the plaque with no more than 10 % of its pixels in another colour, and no worse than 64\'s', () => {
  const differ = (pixels) => {
    const { shown } = bitmap(text(pixels.slice()));
    let lit = 0, wrong = 0;
    for (let y = PLAQUE.top; y <= PLAQUE.bottom; y++) {
      for (let x = PLAQUE.left; x <= PLAQUE.right; x++) {
        if (pixels[at(x, y)]) lit++;
        if (shown[at(x, y)] !== pixels[at(x, y)]) wrong++;
      }
    }
    return { lit, wrong };
  };
  const now = differ(after), was = differ(before);
  assert.ok(now.wrong <= 0.1 * now.lit, `${now.wrong} of ${now.lit}`);
  assert.ok(now.wrong <= was.wrong, `${now.wrong}, against 64's ${was.wrong}`);
});
