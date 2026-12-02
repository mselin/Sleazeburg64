// SPDX-License-Identifier: GPL-2.0-or-later
// Sleazeburg128's GAGGLE cameras' places and characters (tools/cams.mjs), as tools/assets.mjs writes them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BLD, FOUNT, GRASS, LOT, MW, NB, PB, PLAZA, ROAD, TREE, WALK, WATER, generate } from './city.mjs';
import {
  CAM_CHARS, CAM_CORNER, CAM_EVERY, CAM_LOOKS, CAM_SEE, CAM_TILES, RED_MULTI, SIGHT_BYTES, SIGHT_CELL, SIGHT_CELLS,
  camGlyph, camKind, camSees, camSpots, camTileAt, camWallAt, sightAt, sightSays, sightTable,
} from './cams.mjs';

const dir = mkdtempSync(join(tmpdir(), 'sleazeburg-cams-'));
execFileSync(process.execPath, [new URL('./assets.mjs', import.meta.url).pathname, dir]);
const read = (name) => readFileSync(join(dir, name));
const [chars, tiles, map] = ['chars.bin', 'tiles.bin', 'map.bin'].map(read);
const [chars128, tiles128, map128, looks, sight] = ['chars128.bin', 'tiles128.bin', 'map128.bin', 'cams128.bin', 'cams128-sight.bin'].map(read);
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

test('a camera is black on a dark grey pole, its light red when lit, lying when down, over the pavement', () => {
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
    // Down: the pole lying in row 6 from the side away from the camera, the camera a pixel wide in rows 5-7 at
    // the other side (the right for kind A, the left for B); the rest the pavement.
    const down = pixels(look('down')), end = k ? 0 : 3;
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 4; x++) {
        const want = x === end && y >= 5 ? 2 : y === 6 ? 0 : was[y][x];
        assert.equal(down[y][x], want, `down, kind ${k}, at ${x},${y}`);
      }
    assert.deepEqual([...look('down')], camGlyph(k, 'down', under));
    assert.ok(pixels(under).every((r) => r.every((v) => v !== 2 && v !== 3)), 'nothing black or red in the pavement');
  }
});

test('a camera\'s view is stopped by buildings, trees and the edge of the world, not by water', () => {
  const one = (t) => new Uint8Array(MW * MW).fill(t);
  for (const t of [BLD, TREE]) assert.equal(camWallAt(one(t), 100, 100), true, `tile ${t}`);
  for (const t of [ROAD, WALK, GRASS, WATER, LOT, PLAZA, FOUNT]) assert.equal(camWallAt(one(t), 100, 100), false, `tile ${t}`);
  const road = one(ROAD);
  for (const [x, y] of [[-1, 5], [5, -1], [MW * 16, 5], [5, MW * 16]]) assert.equal(camWallAt(road, x, y), true, `${x},${y}`);
  assert.equal(camWallAt(road, MW * 16 - 1, MW * 16 - 1), false);
  // Out to CAM_SEE and no further; a building's tile between hides what is behind it, but not what is before it.
  const cam = { x: 400, y: 400 };
  assert.equal(camSees(road, cam, 400 + CAM_SEE, 400), true);
  assert.equal(camSees(road, cam, 401 + CAM_SEE, 400), false);
  assert.equal(camSees(road, cam, 400 + 63, 400 + 63), true, '89 away');
  assert.equal(camSees(road, cam, 400 + 64, 400 + 64), false, '90.5 away');
  const wall = Uint8Array.from(road);
  wall[(400 >> 4) * MW + (448 >> 4)] = BLD; // x 448-463
  assert.equal(camSees(wall, cam, 440, 400), true);
  assert.equal(camSees(wall, cam, 470, 400), false);
  assert.equal(camSees(wall, cam, 400, 470), true, 'not in the way');
});

test('a camera\'s table holds what it sees from each cell\'s middle, and all it sees', () => {
  assert.equal(SIGHT_BYTES, 72);
  spots.forEach((spot) => {
    const table = sightTable(types, spot), at = sightAt(spot);
    assert.equal(at.x & (SIGHT_CELL - 1), 0);
    assert.equal(at.y & (SIGHT_CELL - 1), 0);
    for (let r = 0; r < SIGHT_CELLS; r++)
      for (let c = 0; c < SIGHT_CELLS; c++) {
        const x = at.x + c * SIGHT_CELL, y = at.y + r * SIGHT_CELL, sees = camSees(types, spot, x + 4, y + 4);
        assert.equal(((table[r * 3 + Math.floor(c / 8)] << (c % 8)) & 128) !== 0, sees, `${spot.x},${spot.y}: cell ${c},${r}`);
        for (const [u, v] of [[0, 0], [7, 0], [0, 7], [7, 7], [3, 5]]) assert.equal(sightSays(table, spot, x + u, y + v), sees);
      }
    // Everything it sees within the table: the table reaches past CAM_SEE each way.
    assert.ok(at.x <= spot.x - CAM_SEE && at.x + SIGHT_CELLS * SIGHT_CELL > spot.x + CAM_SEE, `${spot.x}`);
    assert.ok(at.y <= spot.y - CAM_SEE && at.y + SIGHT_CELLS * SIGHT_CELL > spot.y + CAM_SEE, `${spot.y}`);
    assert.equal(sightSays(table, spot, at.x - 1, spot.y), false);
    assert.equal(sightSays(table, spot, spot.x, at.y + SIGHT_CELLS * SIGHT_CELL), false);
  });
});

test('to the pixel, the tables say what the cameras see nearly everywhere, and only one camera sees a place', () => {
  // By cells of 8 pixels, a table is a little out at the edges of what a camera sees: here, how much, over every
  // whole pixel within 100 of a camera.
  let all = 0, agree = 0;
  spots.forEach((spot) => {
    const table = sightTable(types, spot);
    for (let y = spot.y - 100; y <= spot.y + 100; y++)
      for (let x = spot.x - 100; x <= spot.x + 100; x++, all++) if (camSees(types, spot, x, y) === sightSays(table, spot, x, y)) agree++;
  });
  assert.ok(agree / all > 0.975, `${((100 * agree) / all).toFixed(2)}% the same`);
  // A table's cells reach no further than CAM_SEE and half a cell's diagonal from its camera; the cameras stand
  // further apart than twice that, so the first that sees the player (js/cams.js's seenBy) is the only one.
  for (const a of spots)
    for (const b of spots)
      if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 2 * (CAM_SEE + Math.SQRT2 * SIGHT_CELL / 2), `${a.x},${a.y} and ${b.x},${b.y}`);
});

test('the car\'s reach from a camera is in its sight square and no other\'s, so sight finds the camera it rams', () => {
  // src/cams.asm's watch looks for the camera the car rams (its middle within NEAR either way of the camera's foot)
  // only in the sight square that has the car's middle, the first it comes to: so none but the camera's own may.
  const near = Number(/^NEAR\s+=\s+(\d+)/m.exec(readFileSync(new URL('../src/cams.asm', import.meta.url), 'utf8'))[1]);
  assert.equal(near, 13);
  const side = SIGHT_CELLS * SIGHT_CELL, holds = (o, x0, x1, y0, y1) => x1 >= o.x && x0 < o.x + side && y1 >= o.y && y0 < o.y + side;
  for (const a of spots) {
    const [x0, x1, y0, y1] = [a.x - near, a.x + near, a.y - near, a.y + near], own = sightAt(a);
    assert.ok(x0 >= own.x && x1 < own.x + side && y0 >= own.y && y1 < own.y + side, `${a.x},${a.y}: in its own`);
    for (const b of spots) if (a !== b) assert.equal(holds(sightAt(b), x0, x1, y0, y1), false, `${a.x},${a.y} in ${b.x},${b.y}'s`);
  }
});

test('bank 1 has the cameras\' places, their tables\' and the tables, in camSpots\' order', () => {
  const n = spots.length;
  assert.equal(sight.length, 8 * n + n * SIGHT_BYTES);
  const word = (k, i) => sight[2 * k * n + i] | (sight[(2 * k + 1) * n + i] << 8);
  const signed = (v) => (v >= 32768 ? v - 65536 : v);
  spots.forEach((spot, i) => {
    assert.equal(word(0, i), spot.x);
    assert.equal(word(1, i), spot.y);
    assert.equal(signed(word(2, i)), sightAt(spot).x);
    assert.equal(signed(word(3, i)), sightAt(spot).y);
    assert.deepEqual(sight.subarray(8 * n + i * SIGHT_BYTES, 8 * n + (i + 1) * SIGHT_BYTES), Buffer.from(sightTable(types, spot)));
  });
  assert.ok(spots.some((s) => sightAt(s).x < 0), 'a table off the map\'s left, kept as two\'s complement');
});
