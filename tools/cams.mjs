// SPDX-License-Identifier: GPL-2.0-or-later
// Sleazeburg128's GAGGLE cameras (the browser game's specs/design.md "GAGGLE cameras", its js/cams.js): where
// they stand, the characters that draw them, and what they see. Modern difficulty only; the C64 build has none
// (#123).
//
// 17 cameras stand on the pavement, each at a corner of a crossing. tools/assets.mjs draws the C64's city and gives
// it to cityWithCams, which puts the cameras in: start there. What the cameras do is in src/cams.asm, in RAM bank 1.
//
// How they are drawn. A camera's tile is the pavement's, but a tile of its own, 78 or 79, whose top-left (kind A)
// or top-right (kind B) character is one of its own, 118 or 119: the one the camera is in. Each character holds the
// pavement's pixels too, so on classic, where nothing draws a camera there, the city looks as it always has. On
// modern, bank 1 draws the camera into it: a black camera on a dark grey pole, with a light at its front in the
// tile's own colour (red: a multicolour character's own colour is one of the first eight, so not the design's light
// red) when lit. Every character of a kind shows the same camera; no two cameras of one kind come within a screen of
// each other, so the one on screen is the one drawn.
//
// What they see. Working out each frame whether a wall is in the way is too much for the C128, so it is worked out
// here for every place around each camera, a bit each, and bank 1 looks it up.
//
// Where they differ from the browser game's. The design's camera is 11 pixels tall and stands up from the corner;
// here it is the character's 8 rows, from the top of the tile, and a pixel is two wide: the pole is the third of
// four pixels across (the second for kind B), so up to two screen pixels from where the design has it. Three cameras
// (7, 15 and 16) stand at 10 across in their tile, kind B; two of those (7 and 16) are 10 down too, below the top
// characters, and are drawn in the top one, a few pixels higher than the design's.
import { BLD, MW, NB, PB, PLAZA, TREE, WALK, WATER } from './city.mjs';

// ---------- Sleazeburg128's city: the C64's, with the cameras in it ----------

/**
 * Takes the C64's city: `types`, what each place is (tools/city.mjs's generate()), and `map`, its tile numbers;
 * the tables by tile and the character set, as tools/assets.mjs lays them out; and `walk`, the pavement's tile
 * number. Then what there is room for: `tileCount` tiles there are, of `room` the tables have room for; the first
 * character after the city's, `firstFree`, and the first the car radio has, `radio`.
 *
 * Gives copies of the map, the tables and the characters with the cameras in them; where they stand (`spots`); and
 * what bank 1 keeps (src/cams.asm): how they look (`looks`), and where they are and what they see (`sight`).
 */
export function cityWithCams({ types, map, tileData, charset, walk, tileCount, room, firstFree, radio }) {
  if (tileCount > CAM_TILES[0] || CAM_TILES[1] >= room) throw new Error('no room for the cameras\' tiles');
  if (firstFree > CAM_CHARS[0] || CAM_CHARS[1] >= radio) throw new Error('no room for the cameras\' characters');
  const map128 = Uint8Array.from(map), tiles128 = Uint8Array.from(tileData), chars128 = Uint8Array.from(charset);
  const spots = camSpots(types);
  for (const spot of spots) {
    const at = camTileAt(spot);
    if (map[at] !== walk) throw new Error(`the camera at ${spot.x},${spot.y} is not on a pavement tile`);
    map128[at] = CAM_TILES[camKind(spot)];
  }
  const under = [0, 1].map((k) => charset.subarray(tileData[k * 256 + walk] * 8).subarray(0, 8)); // the pavement's
  for (const k of [0, 1]) { // each kind's tile: the pavement's, but for the camera's character and the colour
    const t = CAM_TILES[k];
    for (let q = 0; q < 4; q++) tiles128[q * 256 + t] = tileData[q * 256 + walk];
    tiles128[k * 256 + t] = CAM_CHARS[k];
    tiles128[1280 + t] = tileData[1280 + walk]; // what it is to a car: pavement
    tiles128[1536 + t] = RED_MULTI;
    chars128.set(under[k], CAM_CHARS[k] * 8);
  }
  const looks = new Uint8Array(CAM_LOOKS.length * 16);
  CAM_LOOKS.forEach((look, n) => [0, 1].forEach((k) => looks.set(camGlyph(k, look, under[k]), n * 16 + k * 8)));
  return { map128, tiles128, chars128, looks, spots, sight: camSight(types, spots) };
}

// ---------- where they stand ----------
// At each crossing where 3 x avenue + 2 x street is a multiple of 5, at the first corner round from the south-east
// that is pavement or plaza, 22 pixels each way from the crossing's middle: 17 of them, all on pavement.
export const CAM_EVERY = 5; // (the browser game's CAM.every)
export const CAM_CORNER = 22; // pixels each way from a crossing's middle
const T = 16, BLK = PB * T; // a tile and a block, in pixels

/** Where the cameras stand, in city pixels, as the browser game's camSpots(). */
export function camSpots(map) {
  const tileAt = (x, y) => {
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    return tx < 0 || ty < 0 || tx >= MW || ty >= MW ? WATER : map[ty * MW + tx];
  };
  const spots = [];
  for (let i = 0; i <= NB; i++)
    for (let j = 0; j <= NB; j++) {
      if ((3 * i + 2 * j) % CAM_EVERY) continue;
      const cx = i * BLK + 16, cy = j * BLK + 16;
      for (const [u, v] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        const x = cx + CAM_CORNER * u, y = cy + CAM_CORNER * v, t = tileAt(x, y);
        if (t === WALK || t === PLAZA) {
          spots.push({ x, y });
          break;
        }
      }
    }
  return spots;
}
/** A camera's kind: 0 (A) in the left half of its tile, 1 (B) in the right. */
export const camKind = (spot) => ((spot.x & 15) < 8 ? 0 : 1);
/** The map byte a camera stands on. */
export const camTileAt = (spot) => (spot.y >> 4) * MW + (spot.x >> 4);

// ---------- how they look ----------

/** The tiles and characters of the two kinds: A has the camera in its tile's top-left character, B top-right. */
export const CAM_TILES = [78, 79];
export const CAM_CHARS = [118, 119];
export const RED_MULTI = 2 | 8; // the cameras' tiles' colour: red, multicolour
/**
 * A camera character's looks, as bank 1 keeps them (build/cams128.bin, 16 bytes each: kind A's character, then
 * B's): none, the pavement's (classic, where a game on modern may have left a camera drawn), unlit, lit, and
 * down (knocked out of order: the pole lying, the camera at its end, as the browser game draws a dead camera).
 */
export const CAM_LOOKS = ['none', 'unlit', 'lit', 'down'];

/**
 * The character of a camera of `kind`, `look` (CAM_LOOKS) over the pavement character `under` (8 bytes): for
 * none, the pavement's; else the camera 3 pixels wide in rows 0-2, black (2), with the light at its front, the
 * right, in rows 1-2 (the tile's colour, 3, when lit, else black), and the pole under the camera's middle, rows
 * 3-7, dark grey (0, the background). Kind B's is a pixel further left. Down: the pole lying in row 6, three
 * pixels from the left (kind A) or the right (B), and the camera at its end, a pixel wide in rows 5-7.
 */
export function camGlyph(kind, look, under) {
  if (look === 'none') return Array.from(under);
  const rows = unpack(under), at = kind ? -1 : 0;
  if (look === 'down') {
    for (let x = 0; x < 3; x++) rows[6][kind ? 3 - x : x] = 0;
    for (let y = 5; y < 8; y++) rows[y][kind ? 0 : 3] = 2;
    return pack(rows);
  }
  for (let y = 0; y < 3; y++) for (let x = 1; x <= 3; x++) rows[y][x + at] = 2;
  for (let y = 1; y < 3; y++) rows[y][3 + at] = look === 'lit' ? 3 : 2;
  for (let y = 3; y < 8; y++) rows[y][2 + at] = 0;
  return pack(rows);
}

/** A character's eight bytes as rows of four pixels, 0-3 each, and back. */
const unpack = (bytes) => Array.from(bytes, (b) => [6, 4, 2, 0].map((s) => (b >> s) & 3));
const pack = (rows) => rows.map((r) => r.reduce((b, v) => (b << 2) | v, 0));
// ---------- what they see ----------

export const CAM_SEE = 90; // how far a camera sees, in pixels (CAM.see)
const LOOK_STEP = 4; // how often along the way it looks for a wall
/** Whether (x, y) stops a camera's view: the edge of the world, a building or a tree (js/world.js's wallAt). */
export function camWallAt(map, x, y) {
  if (x < 0 || y < 0 || x >= MW * T || y >= MW * T) return true;
  const t = map[Math.floor(y / T) * MW + Math.floor(x / T)];
  return t === BLD || t === TREE;
}
/** Whether a working camera at `spot` sees (x, y), as js/cams.js's sees(): near enough, and no wall in the way. */
export function camSees(map, spot, x, y) {
  const dx = x - spot.x, dy = y - spot.y, d = Math.hypot(dx, dy);
  if (d > CAM_SEE) return false;
  for (let s = LOOK_STEP; s < d; s += LOOK_STEP)
    if (camWallAt(map, spot.x + (dx * s) / d, spot.y + (dy * s) / d)) return false;
  return true;
}

/**
 * Bank 1 keeps what each camera sees as a table of bits: 24 x 24 cells of 8 x 8 pixels, from `sightAt(spot)`, a
 * bit for whether the camera sees the cell's middle; three bytes a row, the leftmost cell in a byte's top bit.
 * Everything a camera sees is within CAM_SEE of it, so within the table.
 */
export const SIGHT_CELL = 8, SIGHT_CELLS = 24, SIGHT_BYTES = SIGHT_CELLS * SIGHT_CELLS / 8;
export const sightAt = (spot) => ({
  x: Math.floor((spot.x - CAM_SEE) / SIGHT_CELL) * SIGHT_CELL,
  y: Math.floor((spot.y - CAM_SEE) / SIGHT_CELL) * SIGHT_CELL,
});
export function sightTable(map, spot) {
  const at = sightAt(spot), bits = new Uint8Array(SIGHT_BYTES);
  for (let r = 0; r < SIGHT_CELLS; r++)
    for (let c = 0; c < SIGHT_CELLS; c++)
      if (camSees(map, spot, at.x + c * SIGHT_CELL + SIGHT_CELL / 2, at.y + r * SIGHT_CELL + SIGHT_CELL / 2))
        bits[r * 3 + (c >> 3)] |= 0x80 >> (c & 7);
  return bits;
}
/** Whether a camera's table says it sees (x, y), in whole pixels: as bank 1 looks it up. */
export function sightSays(table, spot, x, y) {
  const at = sightAt(spot), c = Math.floor((x - at.x) / SIGHT_CELL), r = Math.floor((y - at.y) / SIGHT_CELL);
  if (c < 0 || r < 0 || c >= SIGHT_CELLS || r >= SIGHT_CELLS) return false;
  return (table[r * 3 + (c >> 3)] & (0x80 >> (c & 7))) !== 0;
}
/**
 * What bank 1 keeps of the cameras (build/cams128-sight.bin, src/cams.asm's `sight`), in camSpots' order, a byte
 * each in eight lists: where each stands (x low, x high, y low, y high), then where its table starts (the same,
 * as 16-bit two's complement: it can be off the map's top or left); then the tables, SIGHT_BYTES each.
 */
function camSight(map, spots) {
  const n = spots.length, out = new Uint8Array(8 * n + n * SIGHT_BYTES);
  spots.forEach((spot, i) => {
    const at = sightAt(spot);
    [spot.x, spot.y, at.x, at.y].forEach((v, k) => {
      out[2 * k * n + i] = v & 255;
      out[(2 * k + 1) * n + i] = (v >> 8) & 255;
    });
    out.set(sightTable(map, spot), 8 * n + i * SIGHT_BYTES);
  });
  return out;
}
