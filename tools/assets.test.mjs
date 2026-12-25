// SPDX-License-Identifier: GPL-2.0-or-later
// Tests of what tools/assets.mjs draws, run as the build runs it, into a directory of its own: that the city is the
// browser game's, that the characters, tiles and frames are where the program expects them and have the limits it
// counts on, and that what it mirrors or turns instead of keeping comes out the same. How the pictures look on the
// screen is for the end-to-end tests; the GAGGLE cameras' files are tools/cams.test.mjs's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BLD, CITY_CHECKSUM, FOUNT, GRASS, MW, PLAZA, ROAD, TREE, WALK, WATER, checksum, generate } from './city.mjs';

const dir = mkdtempSync(join(tmpdir(), 'sleazeburg-assets-'));
execFileSync(process.execPath, [new URL('./assets.mjs', import.meta.url).pathname, dir]);
const chars = readFileSync(join(dir, 'chars.bin'));
const tiles = readFileSync(join(dir, 'tiles.bin'));
const map = readFileSync(join(dir, 'map.bin'));
const car = readFileSync(join(dir, 'car.bin'));
const player = readFileSync(join(dir, 'player.bin'));
const playerMade = readFileSync(join(dir, 'player-made.bin'));
const playerAll = readFileSync(join(dir, 'player-all.bin'));
const skaters = readFileSync(join(dir, 'skaters.bin'));
const scooters = readFileSync(join(dir, 'scooters.bin'));
const bar = readFileSync(join(dir, 'bar.bin'));
const hazard = readFileSync(join(dir, 'hazard.bin'));

test('the city is the same one as in the browser game', () => {
  const city = generate();
  assert.equal(checksum(city.map), CITY_CHECKSUM);
  assert.equal(city.map[0], ROAD, 'the north-west corner is a crossing');
  assert.equal(city.map[2 * MW + 5], WALK);
  assert.equal(city.map[9 * MW + 4 * 12 + 6], WATER, 'the canal');
});

test('the files are the sizes the program expects', () => {
  assert.equal(chars.length, 2048, '256 characters of 8 bytes');
  assert.equal(tiles.length, 7 * 256, 'seven tables by tile: four characters, a page left empty, a kind and a colour');
  assert.equal(car.length, 16 * 64, 'the car in 16 directions, a sprite each');
  assert.equal(map.length, MW * MW);
});

test('every map byte names a tile that exists, and every tile uses real tile characters', () => {
  const used = new Set(map);
  const count = Math.max(...used) + 1;
  assert.equal(used.size, count, 'tile numbers are used without gaps');
  assert.ok(count <= 80, 'no more than the 80 tiles the program has room for (TILE_ROOM in src/main.asm)');
  for (const t of used) {
    for (let quarter = 0; quarter < 4; quarter++) {
      const ch = tiles[quarter * 256 + t];
      assert.ok(ch >= 64, `tile ${t} uses character ${ch}, which is in the font`);
      assert.ok(chars.subarray(ch * 8, ch * 8 + 8) !== undefined);
    }
  }
});

test('no two tile characters are alike, and they end before the car radio\'s room at character 120', () => {
  const used = new Set();
  for (const t of new Set(map)) for (let quarter = 0; quarter < 4; quarter++) used.add(tiles[quarter * 256 + t]);
  const seen = new Map();
  for (const ch of used) {
    assert.ok(ch < 120, `character ${ch} is in the car radio's room (src/main.asm, tools/assets.mjs)`);
    const pixels = [...chars.subarray(ch * 8, ch * 8 + 8)].join(',');
    assert.ok(!seen.has(pixels), `characters ${seen.get(pixels)} and ${ch} are alike`);
    seen.set(pixels, ch);
  }
});

test('colour memory is worked out a tile at a time: each tile has one colour, a multicolour one', () => {
  for (const t of new Set(map)) {
    const colour = tiles[1536 + t];
    assert.ok(colour >= 8 && colour <= 15, `tile ${t} has colour ${colour}: multicolour needs 8 to 15`);
  }
});

test('the last byte of the character set is empty: it is what the video chip shows when idle', () => {
  assert.equal(chars[2047], 0);
});

test('the font is in place: A is character 1 and is not blank', () => {
  const a = chars.subarray(8, 16);
  assert.ok(a.some((b) => b !== 0));
  assert.deepEqual([...chars.subarray(32 * 8, 33 * 8)], [0, 0, 0, 0, 0, 0, 0, 0], 'space is blank');
  // Text is drawn two-colour, so font characters only use whole screen pixels in the left six columns.
  for (let ch = 0; ch < 64; ch++) for (let r = 0; r < 8; r++) assert.equal(chars[ch * 8 + r] & 0x83, 0);
});

test('every tile has the kind its ground has in the city: buildings and trees are walls, grass is grass', () => {
  const city = generate();
  const kindOf = { [BLD]: 1, [TREE]: 1, [GRASS]: 2, [WATER]: 3, [FOUNT]: 3, [WALK]: 4, [PLAZA]: 4 };
  for (let i = 0; i < map.length; i++) assert.equal(tiles[1280 + map[i]], kindOf[city.map[i]] ?? 0, `tile ${i % MW},${Math.floor(i / MW)}`);
});

test('the skaters (classic\'s riders): side on across a board along the way they go, then lying beside it', () => {
  assert.equal(skaters.length, 5 * 64, 'four ways and lying, as the scooter riders');
  assert.equal(scooters.length, 5 * 64, 'Sleazeburg128 swaps them in place for modern');
  const px = (f, m, r) => (skaters[f * 64 + r * 3 + (m >> 2)] >> (6 - 2 * (m & 3))) & 3; // multicolour pixel m of row r
  const box = (f) => {
    let w = 0, h = 0;
    for (let r = 0; r < 21; r++) for (let m = 0; m < 12; m++) if (px(f, m, r)) [w, h] = [Math.max(w, Math.abs(2 * m + 1 - 12)), Math.max(h, Math.abs(r - 10))];
    return [w, h]; // half its width and height, in hi-res pixels
  };
  for (const f of [0, 2]) assert.ok(box(f)[0] > box(f)[1] + 3, `going east or west, the board lies across (${box(f)})`);
  for (const f of [1, 3]) assert.ok(box(f)[1] > box(f)[0] + 3, `going south or north, it lies up and down (${box(f)})`);
  for (let f = 0; f < 4; f++) {
    const seen = new Set();
    for (let r = 0; r < 21; r++) for (let m = 0; m < 12; m++) seen.add(px(f, m, r));
    assert.deepEqual([...seen].sort(), [0, 1, 2, 3], `way ${f}: black (board, outline), the hoodie, and yellow (face, hands)`);
  }
  // Going west is going east turned half round: the face is to the right of the way they go, either way.
  for (let r = 0; r < 20; r++) for (let m = 0; m < 12; m++) assert.equal(px(2, 11 - m, 19 - r), px(0, m, r), `pixel ${m},${r}`);
  for (let f = 0; f < 5; f++) assert.ok(!skaters.subarray(f * 64, f * 64 + 63).equals(scooters.subarray(f * 64, f * 64 + 63)), `frame ${f} is not the scooter rider's`);
});

test('the car looks the same turned a quarter turn: its 16 directions are one shape rotated', () => {
  const pixel = (k, i, j) => (car[k * 64 + j * 3 + (i >> 3)] >> (7 - (i & 7))) & 1;
  const count = (k) => { let n = 0; for (let j = 0; j < 21; j++) for (let i = 0; i < 24; i++) n += pixel(k, i, j); return n; };
  // Facing east and facing south are the same picture turned about the car's centre, sprite pixel (12, 10).
  for (let j = 0; j < 21; j++)
    for (let i = 0; i < 24; i++) {
      const si = 12 - (j - 10), sj = 10 + (i - 12); // (i, j) turned a quarter turn clockwise
      if (si >= 0 && si < 24 && sj >= 0 && sj < 21) assert.equal(pixel(4, si, sj), pixel(0, i, j), `pixel ${i},${j}`);
    }
  for (let k = 0; k < 16; k++) assert.ok(count(k) > 120 && count(k) < 200, `direction ${k} has a car-sized number of pixels (${count(k)})`);
  for (let k = 0; k < 16; k++) assert.equal(car[k * 64 + 63], 0, 'the 64th byte of each sprite is unused');
});

test('a lit police car\'s light bar: its own frame, across the car\'s middle, inside it, the same for k and k + 8', () => {
  assert.equal(bar.length, 37, 'the first half of the table: the rest is the same mirrored');
  // The frame as police.lit_make makes it: rows 6-14, the middle byte entry 8r + way (past the half kept, entry
  // 72 minus that), and its bit 7 in the byte after.
  const frameOf = (k) => {
    const f = new Uint8Array(63);
    for (let r = 0; r < 9; r++) {
      const i = r * 8 + (k & 7), b = bar[i < bar.length ? i : 72 - i];
      f[(6 + r) * 3 + 1] = b;
      f[(6 + r) * 3 + 2] = b & 0x80;
    }
    return f;
  };
  for (let k = 0; k < 16; k++) {
    const f = frameOf(k), body = car.subarray(k * 64, k * 64 + 63);
    const a = (k * Math.PI) / 8;
    let n = 0, left = 0, right = 0;
    for (let j = 0; j < 21; j++)
      for (let i = 0; i < 24; i++) {
        if (!(f[j * 3 + (i >> 3)] & (0x80 >> (i & 7)))) continue;
        n++;
        assert.ok(body[j * 3 + (i >> 3)] & (0x80 >> (i & 7)), `direction ${k}: pixel ${i},${j} is on the car`);
        const u = (i - 12) * Math.cos(a) + (j - 10) * Math.sin(a), v = -(i - 12) * Math.sin(a) + (j - 10) * Math.cos(a);
        assert.ok(Math.abs(u) <= 1.5 && Math.abs(v) <= 4.5, `direction ${k}: pixel ${i},${j} is on the bar (${u}, ${v})`);
        if (v <= -3) left++;
        if (v >= 3) right++;
      }
    assert.ok(n >= 15 && n <= 36, `direction ${k}: a bar's worth of pixels (${n})`);
    assert.ok(left > 0 && right > 0, `direction ${k}: across the car, from side to side (${left}, ${right})`);
  }
});

test('an alarmed car\'s hazard lights: four 3 x 3 squares at its corners, on the car, the same for k and k + 8', () => {
  assert.equal(hazard.length, 8 * 64, 'eight directions: the other eight are the same');
  const pixel = (k, i, j) => (hazard[(k & 7) * 64 + j * 3 + (i >> 3)] >> (7 - (i & 7))) & 1;
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8, body = car.subarray(k * 64, k * 64 + 63);
    let n = 0;
    const corners = [0, 0, 0, 0];
    for (let j = 0; j < 21; j++)
      for (let i = 0; i < 24; i++) {
        if (!pixel(k, i, j)) continue;
        n++;
        // Each pixel is in a square centred within half a pixel of a corner (along ±8, across ±3.5), so at most
        // 1.5 from it each way.
        const near = [[8, 3.5], [8, -3.5], [-8, 3.5], [-8, -3.5]].findIndex(([u, v]) =>
          Math.abs(i - 12 - (u * Math.cos(a) - v * Math.sin(a))) <= 1.5 + 1e-9 &&
          Math.abs(j - 10 - (u * Math.sin(a) + v * Math.cos(a))) <= 1.5 + 1e-9);
        assert.ok(near >= 0, `direction ${k}: pixel ${i},${j} is at a corner`);
        corners[near]++;
        // (Facing straight along a side, a square's outer column may be just off the car's rounded corner.)
      }
    assert.equal(n, 36, `direction ${k}: four squares of nine pixels`);
    assert.deepEqual(corners, [9, 9, 9, 9], `direction ${k}: one square at each corner`);
    let on = 0;
    for (let j = 0; j < 21; j++) for (let i = 0; i < 24; i++) if (pixel(k, i, j) && body[j * 3 + (i >> 3)] & (0x80 >> (i & 7))) on++;
    assert.ok(on >= 20, `direction ${k}: mostly over the car (${on} of 36)`);
  }
  // Facing east and facing south are the same picture turned a quarter turn about the centre, pixel (12, 10).
  for (let j = 0; j < 21; j++)
    for (let i = 0; i < 24; i++) {
      const si = 12 - (j - 10), sj = 10 + (i - 12);
      if (si >= 0 && si < 24 && sj >= 0 && sj < 21) assert.equal(pixel(4, si, sj), pixel(0, i, j), `pixel ${i},${j}`);
    }
  for (let k = 0; k < 8; k++) assert.equal(hazard[k * 64 + 63], 0, 'the 64th byte of each sprite is unused');
});

test('Big Honk: eight multicolour frames after the tile characters, outlined in black, in his colours', () => {
  const FIRST = 184; // his first character: the program's HONK_SPRITE is 64 bytes in from $3800 ... $3dc0
  const lastTileChar = Math.max(...tiles.subarray(0, 1024));
  assert.ok(lastTileChar < FIRST, `the tile characters (to ${lastTileChar}) end before his frames`);
  const pair = (f, m, j) => (chars[FIRST * 8 + f * 64 + j * 3 + (m >> 2)] >> (6 - 2 * (m & 3))) & 3;
  for (let f = 0; f < 8; f++) {
    const counts = [0, 0, 0, 0];
    for (let j = 0; j < 21; j++)
      for (let m = 0; m < 12; m++) {
        const p = pair(f, m, j);
        counts[p]++;
        if (p < 2) continue;
        // White (his own colour) and yellow (beak and chain) never touch the sprite's edge or a clear pixel.
        for (const [dm, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const mm = m + dm, jj = j + dj;
          assert.ok(mm >= 0 && mm < 12 && jj >= 0 && jj < 21 && pair(f, mm, jj) !== 0, `frame ${f}: pixel ${m},${j} is outlined`);
        }
      }
    assert.ok(counts[1] > 20 && counts[2] > 15 && counts[3] >= 4, `frame ${f} has black, white and yellow (${counts})`);
    assert.equal(chars[FIRST * 8 + f * 64 + 63], 0, 'the 64th byte of each sprite is unused');
  }
  // Facing west is facing east turned half round, and north is south; and with his wings out he is wider.
  for (const flap of [0, 1])
    for (let j = 0; j < 21; j++)
      for (let m = 0; m < 12; m++) {
        assert.equal(pair(4 + flap, m, j), pair(flap, 11 - m, 20 - j), `west and east, ${m},${j}`);
        assert.equal(pair(6 + flap, m, j), pair(2 + flap, 11 - m, 20 - j), `north and south, ${m},${j}`);
      }
  const rows = (f) => new Set(Array.from({ length: 252 }, (_, i) => i).filter((i) => pair(f, i % 12, Math.floor(i / 12))).map((i) => Math.floor(i / 12))).size;
  const columns = (f) => new Set(Array.from({ length: 252 }, (_, i) => i).filter((i) => pair(f, i % 12, Math.floor(i / 12))).map((i) => i % 12)).size;
  assert.ok(rows(1) >= rows(0) + 6, 'facing east, his wings out go up and down');
  assert.ok(columns(3) >= columns(2) + 3, 'facing south, out to the sides');
  // After him, characters 248-255 are the status panel's bars.
});

test('the status panel\'s bars: character 247 + n fills the left n pixel columns of rows 2-5', () => {
  for (let n = 1; n <= 8; n++)
    assert.deepEqual([...chars.subarray((247 + n) * 8, (248 + n) * 8)], [0, 0, ...Array(4).fill((0xff00 >> n) & 0xff), 0, 0], `${n} columns`);
  assert.equal(chars[2047], 0, 'the last byte, row 7 of the full bar, is still empty');
});

test('the player on foot: 50 multicolour frames, each one of the sixteen the program file holds or its mirror image', () => {
  assert.equal(player.length, 16 * 64, 'sixteen frames in the program file');
  assert.equal(playerMade.length, 50, 'and how each of the 50 is made');
  assert.equal(playerAll.length, 50 * 64);
  const pair = (data, f, m, j) => (data[f * 64 + j * 3 + (m >> 2)] >> (6 - 2 * (m & 3))) & 3;
  // Made the way the program makes them: the frame named, flipped left to right (1) and top to bottom
  // within lines 0-19 (2).
  for (let n = 0; n < 50; n++) {
    const from = playerMade[n] >> 2, h = playerMade[n] & 1, v = playerMade[n] & 2;
    assert.ok(from < 16, `frame ${n} is made from one of the sixteen`);
    for (let j = 0; j < 21; j++)
      for (let m = 0; m < 12; m++)
        assert.equal(pair(playerAll, n, m, j), pair(player, from, h ? 11 - m : m, v && j < 20 ? 19 - j : j), `frame ${n}, pixel ${m},${j}`);
    assert.ok(playerAll.subarray(n * 64 + 60, n * 64 + 64).every((b) => b === 0), `frame ${n}: line 20 and the 64th byte are empty`);
  }
  // The forty walking frames (drawn 1/FIGURE size, #126): yellow jacket, black hair and feet, white face and hands,
  // and round all of it a black outline and then a white one, so no black or yellow touches the outside.
  for (let n = 0; n < 40; n++) {
    const counts = [0, 0, 0, 0];
    for (let j = 0; j < 21; j++)
      for (let m = 0; m < 12; m++) {
        const p = pair(playerAll, n, m, j);
        counts[p]++;
        if (p !== 1 && p !== 3) continue;
        for (const [dm, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const mm = m + dm, jj = j + dj;
          assert.ok(mm >= 0 && mm < 12 && jj >= 0 && jj < 21 && pair(playerAll, n, mm, jj) !== 0, `frame ${n}: pixel ${m},${j} is inside the white outline`);
        }
      }
    assert.ok(counts[3] >= 4 && counts[1] >= 14 && counts[2] >= 20, `frame ${n} has yellow, black and white (${counts})`);
  }
  // Standing looks the same from either side: facing east it is its own mirror image top to bottom.
  for (let j = 0; j < 20; j++) for (let m = 0; m < 12; m++) assert.equal(pair(playerAll, 2, m, j), pair(playerAll, 2, m, 19 - j));
  // The two feet take turns: a full stride with the left foot is the mirror image of one with the right.
  for (let j = 0; j < 20; j++) for (let m = 0; m < 12; m++) assert.equal(pair(playerAll, 0, m, j), pair(playerAll, 4, m, 19 - j));
  // Every way they face is drawn differently, and so is every pose.
  const frames = new Set(Array.from({ length: 42 }, (_, n) => playerAll.subarray(n * 64, n * 64 + 64).toString('hex')));
  assert.equal(frames.size, 42, 'no two frames are the same');
});
