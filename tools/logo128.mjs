// SPDX-License-Identifier: GPL-2.0-or-later
// Sleazeburg128's logo: the title picture's plaque says 128 where Sleazeburg 64's says 64.
//
// tools/picture.mjs calls logo128 for Sleazeburg128's title page, before the picture is made a bitmap; start there.
// If the browser game's picture changes, its plaque must still be where this expects it.
//
// The plaque (in the picture's own pixels, two wide: x 0-159, y 0-179) has its 64 at x 58-90, y 123-152, between
// four stripes each side. Here those stripes lose columns from their middles, so that 128 (three digits for
// two) has room, and the digits are drawn as the 64 is painted: yellow at the top, going through orange to light
// red and then purple, each band dithered into the next, a dark edge here and there, and dark blue under each
// underside. The rest of the picture is not touched.

const TOP = 123, BOTTOM = 152;     // the digits' first line, and the line their shadow ends on
const LEFT = 38, RIGHT = 108;      // the inside of the plaque: stripes, digits, black
const GAP = 2;                     // black between digits, and between them and the stripes
const STRIPES = [39, 57, 92, 107]; // where the stripes start and end, left and right of 64
const CENTRE = 73;                 // where 64 is centred

/**
 * The 160 x 200 picture's colours (tools/picture.mjs, colours(): the picture `top` lines down) with 128 on the
 * plaque. Changes `pixels` and returns it.
 */
export function logo128(pixels, width = 160, top = 10) {
  const at = (x, y) => (y + top) * width + x;
  const digits = [1, 2, 8].map((d) => DIGITS[d]);
  const wide = digits.reduce((w, d) => w + d[0].length + GAP, -GAP);
  const first = CENTRE - (wide >> 1), last = first + wide - 1;

  // The plaque's inside as it is to be, a line at a time: worked out whole before any of it goes into the picture,
  // as its stripes come from the picture.
  const out = withShortStripes((x, y) => pixels[at(x, y)], first, last);
  let x0 = first;
  for (const rows of digits) {
    drawDigit(out, rows, x0);
    x0 += rows[0].length + GAP;
  }
  for (let y = TOP; y <= BOTTOM; y++) for (let x = LEFT; x <= RIGHT; x++) pixels[at(x, y)] = out[y - TOP][x - LEFT];
  return pixels;
}

// ---------- the stripes ----------

/** The plaque's lines with its stripes shortened to leave x `first` to `last`, and GAP either side, black. */
function withShortStripes(old, first, last) {
  // The stripes lose as many columns from their middles as the digits need, keeping their ends.
  const cutLeft = STRIPES[1] - (first - GAP - 1), cutRight = last + GAP + 1 - STRIPES[2];
  if (cutLeft < 0 || cutRight < 0) throw new Error('128 is narrower than 64');
  const fromLeft = (STRIPES[0] + STRIPES[1] - cutLeft) >> 1;
  const fromRight = (STRIPES[2] + STRIPES[3] - cutRight) >> 1;
  const from = (x) => { // the picture's column for the plaque's x, or null for black
    if (x < first - GAP) return x < fromLeft ? x : x + cutLeft;
    if (x > last + GAP) return x < fromRight + cutRight ? x - cutRight : x;
    return null;
  };
  const columns = Array.from({ length: RIGHT - LEFT + 1 }, (_, i) => from(LEFT + i));
  return Array.from({ length: BOTTOM - TOP + 1 }, (_, i) => columns.map((x) => (x === null ? 0 : old(x, TOP + i))));
}

// ---------- the digits ----------

/** A digit drawn into the plaque's lines from x `x0` on. */
function drawDigit(lines, rows, x0) {
  const lit = (x, i) => rows[i]?.[x] === '#';
  rows.forEach((row, i) => {
    for (let x = 0; x < row.length; x++) {
      if (!lit(x, i)) continue;
      lines[i][x0 + x - LEFT] = paint(x0 + x, TOP + i, !lit(x - 1, i), !lit(x + 1, i));
      if (!lit(x, i + 1)) lines[i + 1][x0 + x - LEFT] = BLUE; // under each underside
    }
  });
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const YELLOW = 7, ORANGE = 8, BLUE = 6, PURPLE = 4, LIGHT_RED = 10, DARK_GREY = 11, RED = 2;

/**
 * A digit's colour at x, y (picture pixels), as the 64 has it on that line. Where one band goes over
 * into the next, a 4 x 4 pattern (BAYER) says which pixels have which: the lower its number there, the sooner a
 * pixel has the second colour named.
 */
function paint(x, y, leftEdge, rightEdge) {
  const t = BAYER[(y & 3) * 4 + (x & 3)];
  if (y <= 137 && leftEdge) return t < 8 ? DARK_GREY : ORANGE;
  if (y <= 137 && rightEdge) return ORANGE;
  if (y >= 138 && y <= 144 && (leftEdge || rightEdge)) return t < 10 ? DARK_GREY : RED;
  if (y <= 129) return YELLOW;
  if (y <= 133) return t < 2 ? ORANGE : YELLOW;
  if (y <= 137) return t < 6 ? ORANGE : YELLOW;
  if (y === 138) return t < 4 ? ORANGE : t > 12 ? YELLOW : LIGHT_RED;
  if (y <= 142) return LIGHT_RED;
  if (y <= 144) return t < 8 ? PURPLE : LIGHT_RED;
  if (y >= 147 && leftEdge && t < 8) return DARK_GREY;
  return t < 2 ? LIGHT_RED : PURPLE;
}

/** The digits, one string per line, y 123 down to 151: '#' is the digit. */
export const DIGITS = {
  1: [
    '...#####', '..######', '.#######', '########', '##.#####',
    ...Array(24).fill('...#####'),
  ],
  2: [
    '...########...', '..##########..', '.############.', '##############', '##############',
    '#####....#####', '#####....#####', '.###.....#####', '.........#####', '........######',
    '.......######.', '......######..', '.....######...', '....######....', '...######.....',
    '..######......', '.######.......', '######........', '#####.........', '#####.........',
    '#####.........', '#####.........', '#####.........', '##############', '##############',
    '##############', '##############', '##############', '##############',
  ],
  8: [
    '...########...', '..##########..', '.############.', '.############.', '.####....####.',
    '.####....####.', '.####....####.', '.####....####.', '.####....####.', '.############.',
    '..##########..', '.############.', '##############', '#####....#####', '#####....#####',
    '#####....#####', '#####....#####', '#####....#####', '#####....#####', '#####....#####',
    '#####....#####', '#####....#####', '##############', '##############', '##############',
    '##############', '.############.', '..##########..', '...########...',
  ],
};
