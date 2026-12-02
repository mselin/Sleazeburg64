// SPDX-License-Identifier: GPL-2.0-or-later
// Sleazeburg128's GAGGLE cameras' places and characters (tools/cams.mjs), as tools/assets.mjs writes them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MW, NB, PB, PLAZA, WALK, generate } from './city.mjs';
import { CAM_CHARS, CAM_CORNER, CAM_EVERY, CAM_LOOKS, CAM_TILES, RED_MULTI, camGlyph, camKind, camSpots, camTileAt } from './cams.mjs';

const dir = mkdtempSync(join(tmpdir(), 'sleazeburg-cams-'));
execFileSync(process.execPath, [new URL('./assets.mjs', import.meta.url).pathname, dir]);
const read = (name) => readFileSync(join(dir, name));
const [chars, tiles, map] = ['chars.bin', 'tiles.bin', 'map.bin'].map(read);
const [chars128, tiles128, map128, looks] = ['chars128.bin', 'tiles128.bin', 'map128.bin', 'cams128.bin'].map(read);
const types = generate().map;
const spots = camSpots(types);
const walk = map[2 * MW + 5]; // (a pavement tile: tools/assets.test.mjs)
const TL = 0, TR = 256, KIND = 1280, COLOUR = 1536;
const VIEW_W = 304, VIEW_H = 161; // the city on the screen, in pixels (38 columns, src/video.asm's rows)
const pixels = (bytes) => Array.from(bytes, (b) => [6, 4, 2, 0].map((s) => (b >> s) & 3));

test('the cameras stand where the browser game puts them', () => {
  // Its camSpots (js/cams.js) for this city: worked out by hand once, from the rule below, and kept.
  assert.deepEqual(spots.map(({ x, y }) => [x, y]), [
    [38, 38], [38, 998], [230, 230], [230, 1190], [422, 422], [422, 1382], [614, 614], [570, 1530], [806, 806],
    [998, 38], [998, 998], [1190, 230], [1190, 1190], [1382, 422], [1382, 1382], [1530, 614], [1530, 1530],
  ]);
  const BLK = PB * 16, at = (x, y) => types[Math.floor(y / 16) * MW + Math.floor(x / 16)];
  let n = 0;
  for (let i = 0; i <= NB; i++)
    for (let j = 0; j <= NB; j++) {
      if ((3 * i + 2 * j) % CAM_EVERY) continue;
      const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([u, v]) => [i * BLK + 16 + CAM_CORNER * u, j * BLK + 16 + CAM_CORNER * v]);
      const first = corners.findIndex(([x, y]) => at(x, y) === WALK || at(x, y) === PLAZA);
      assert.ok(first >= 0, `a corner at crossing ${i},${j}`);
      assert.deepEqual(spots[n++], { x: corners[first][0], y: corners[first][1] }, `crossing ${i},${j}: the first corner round`);
    }
  assert.equal(n, spots.length, 'one at each crossing the rule picks, and no more');
  for (const s of spots) assert.equal(at(s.x, s.y), WALK, `${s.x},${s.y} on the pavement, so its tile can be the pavement's`);
});

test('no two cameras of a kind are on the screen at once', () => {
  assert.deepEqual(spots.map(camKind), [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1]);
  for (const a of spots)
    for (const b of spots)
      if (a !== b && camKind(a) === camKind(b))
        assert.ok(Math.abs(a.x - b.x) >= VIEW_W + 16 || Math.abs(a.y - b.y) >= VIEW_H + 16, `${a.x},${a.y} and ${b.x},${b.y}`);
});

test('Sleazeburg128\'s map is the C64\'s with the cameras\' tiles where they stand', () => {
  const at = new Map(spots.map((s) => [camTileAt(s), CAM_TILES[camKind(s)]]));
  assert.equal(at.size, spots.length, 'a tile each');
  for (let t = 0; t < MW * MW; t++) assert.equal(map128[t], at.get(t) ?? map[t], `tile ${t}`);
  for (const s of spots) assert.equal(map[camTileAt(s)], walk, 'on the pavement in the C64\'s');
});

test('the cameras\' tiles are the pavement but for the character with the camera, and red', () => {
  for (let t = 0; t < 256; t++)
    if (!CAM_TILES.includes(t)) for (let q = 0; q < 7; q++) assert.equal(tiles128[q * 256 + t], tiles[q * 256 + t], `tile ${t}, table ${q}`);
  CAM_TILES.forEach((t, k) => {
    for (let q = 0; q < 4; q++) assert.equal(tiles[q * 256 + t], 0, `tile ${t} unused in the C64's`);
    for (let q = 0; q < 4; q++) assert.equal(tiles128[q * 256 + t], q === k ? CAM_CHARS[k] : tiles[q * 256 + walk], `tile ${t}, quarter ${q}`);
    assert.equal(tiles128[KIND + t], tiles[KIND + walk], 'pavement to a car');
    assert.equal(tiles128[COLOUR + t], RED_MULTI);
  });
  assert.equal(RED_MULTI & 7, 2, 'red');
  assert.equal(tiles[COLOUR + walk] & 8, 8, 'multicolour, as the pavement');
});

test('the cameras\' characters hold the pavement, and only Sleazeburg128\'s do', () => {
  for (let c = 0; c < 256; c++)
    if (!CAM_CHARS.includes(c)) assert.deepEqual(chars128.subarray(c * 8, c * 8 + 8), chars.subarray(c * 8, c * 8 + 8), `character ${c}`);
  CAM_CHARS.forEach((c, k) => {
    assert.deepEqual([...chars.subarray(c * 8, c * 8 + 8)], [0, 0, 0, 0, 0, 0, 0, 0], `character ${c} unused in the C64's`);
    const under = chars.subarray(tiles[(k ? TR : TL) + walk] * 8, tiles[(k ? TR : TL) + walk] * 8 + 8);
    assert.deepEqual(chars128.subarray(c * 8, c * 8 + 8), under, `character ${c}: the pavement's`);
  });
});

test('a camera is black on a dark grey pole, its light red when lit, over the pavement', () => {
  assert.equal(looks.length, CAM_LOOKS.length * 16);
  for (const k of [0, 1]) {
    const under = chars128.subarray(CAM_CHARS[k] * 8, CAM_CHARS[k] * 8 + 8);
    const look = (name) => looks.subarray(CAM_LOOKS.indexOf(name) * 16 + k * 8, CAM_LOOKS.indexOf(name) * 16 + k * 8 + 8);
    assert.deepEqual(look('none'), under, 'none: the pavement');
    const was = pixels(under), at = k ? -1 : 0;
    for (const name of ['unlit', 'lit']) {
      const px = pixels(look(name));
      // Rows 0-2 the camera, its light the right of them in rows 1-2; rows 3-7 the pole in the middle, between
      // the pavement's own pixels.
      const want = [0, 1, 2].map((y) => [2, 2, y && name === 'lit' ? 3 : 2]);
      for (let y = 3; y < 8; y++) want.push([was[y][1 + at], 0, was[y][3 + at]]);
      assert.deepEqual(px.map((r) => r.slice(1 + at, 4 + at)), want, `${name}, kind ${k}`);
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 4; x++)
          if (x < 1 + at || x > 3 + at) assert.equal(px[y][x], was[y][x], `${name}, kind ${k}: the pavement at ${x},${y}`);
      assert.deepEqual([...look(name)], camGlyph(k, name, under));
    }
    assert.ok(pixels(under).every((r) => r.every((v) => v !== 2 && v !== 3)), 'nothing black or red in the pavement');
  }
});
