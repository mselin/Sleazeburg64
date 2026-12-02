// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the GAGGLE cameras' look in Sleazeburg128 (src/cams.asm, tools/cams.mjs): on modern, set on
// the title page as a player sets it, each camera's character shows it black on a dark grey pole at its corner of
// the crossing, its light red for 34 frames in each 100; on classic the same characters are the pavement, and the
// city looks as the C64's. The real program in x128, the models held to it frame by frame (cams-model.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOY, ROOT } from './vice.mjs';
import { MAP_SIZE, ROWS, assemble, assets, assets128, frontScreen, pictureMismatches, screenMismatches, withProgram } from './game.mjs';
import { World, assertPicture, missed, pass, putOnFoot } from './play.mjs';
import { CAMS } from './cams-model.mjs';
import { P, setRiders } from './people-model.mjs';
import { PALETTE, readPng, title128, writePng } from '../../tools/picture.mjs';
import { CAM_CHARS, CAM_TILES, RED_MULTI } from '../../tools/cams.mjs';

// The title picture as the build makes it (Makefile), for the title page the game starts with.
writeFileSync(join(ROOT, 'build/title128.bin'),
  title128(readPng(readFileSync(join(ROOT, 'assets/title-sunset.png'))), readFileSync(join(ROOT, 'music/sunset.txt'), 'utf8')).bin);
const game = assemble('cams128/game', { defs: { TITLE: 1, C128: 1, SPAWN: 0, HONK: 0 } });
const L = game.labels;
const file = assemble('cams128/sleazeburg128', {
  source: 'src/c128.asm', include: ['build/e2e/cams128'], defs: { GAME_FILE: '"game.prg"', GAME_LABELS: '"game.labels.txt"' },
});
const F = file.labels;
const CIA1_PORT_B = 0xdc01, CIA1_DDR_B = 0xdc03, D_ROW = 0x04; // D: the keyboard's column 2 (port A), row 2 (port B)
const RIDER_COL = 0xff; // people.RIDER_COL: the riders' colour, zero page (a constant: not in the labels)
// The camera at the south-east corner of the crossing of the first avenue and street (tools/cams.mjs), kind A, in
// its tile's top-left character; the player stands on the pavement south of it.
const CAM = { x: 230, y: 230 }, STAND = { x: 230, y: 262 };

/** The game on modern (D pressed on the title page for one of its reads, as riders128.test.mjs) or classic (fire). */
const run = (modern, body) =>
  withProgram(file.prg, async (vice) => {
    await vice.runTo(L['title_page.got_keys']);
    if (modern) {
      await vice.write(CIA1_PORT_B, [~D_ROW & 0xff]);
      await vice.write(CIA1_DDR_B, [D_ROW]);
      await vice.runTo(L['title_page.got_keys']);
      await vice.write(CIA1_DDR_B, [0]);
      await vice.write(CIA1_PORT_B, [0xff]);
    } else await vice.runTo(L['title_page.frame_up']); // fire seen let go (src/title-page.asm), so a press starts
    await vice.joystick(JOY.FIRE);
    await vice.runTo(L.ready);
    await vice.joystick(0);
    assert.equal((await vice.read(RIDER_COL))[0], modern ? P.SCOOTER : P.SKATER, modern ? 'modern' : 'classic');
    setRiders(modern);
    const w = new World({ honk: false, traffic: { spawn: false }, cams: { F, modern } });
    await pass(vice, L, w, 0, 'first');
    await putOnFoot(vice, L, w, STAND.x, STAND.y, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `put on foot, frame ${i}`);
    await body(vice, w);
  }, { machine: 'c128' });

/** The camera's character and its colour on the screen in front, and where on it. */
async function onScreen(vice, w) {
  const col = (CAM.x >> 3) - (w.cam.x >> 3), row = (CAM.y >> 3) - (w.cam.y >> 3);
  assert.ok(col >= 0 && col < 38 && row >= 0 && row < ROWS, `the camera on the screen (column ${col}, row ${row})`);
  const char = (await vice.read((await frontScreen(vice, L)) + row * 40 + col, 1))[0];
  const colour = (await vice.read(0xd800 + row * 40 + col, 1))[0] & 15;
  return { char, colour };
}

/** What is on the screen, border and all (384 x 272), as a PNG called `name` in build/ (CI keeps them). */
async function screenshot(vice, name) {
  const d = await vice.display(), wd = 384, ht = 272, rgb = Buffer.alloc(wd * ht * 3);
  for (let y = 0; y < ht; y++) for (let x = 0; x < wd; x++) rgb.set(PALETTE[d.at(24 - 32 + x, 51 - 35 + y) & 15], (y * wd + x) * 3);
  writeFileSync(join(ROOT, 'build', name), writePng(wd, ht, rgb));
}

test("the cameras' characters are the character set's 118 and 119, and a camera of kind A stands where the tests look", () => {
  assert.equal(L.CAMS_GLYPHS, L.charset + CAM_CHARS[0] * 8);
  assert.equal(L.CAM_CHAR, CAM_CHARS[0]);
  assert.equal(assets128.map[(CAM.y >> 4) * MAP_SIZE + (CAM.x >> 4)], CAM_TILES[0], 'a camera of kind A where this one stands');
});

test('modern: a camera is drawn at its corner, its light lit for 34 frames in each 100, and the picture is right', () =>
  run(true, async (vice, w) => {
    assert.deepEqual(await onScreen(vice, w), { char: CAM_CHARS[0], colour: RED_MULTI }, "the camera's character, red multicolour");
    assert.deepEqual(await screenMismatches(vice, w.cam.x, w.cam.y, L, assets128), [], "the screen: Sleazeburg128's city");
    // A hundred frames, none late: the clock a frame on in each, round at 100, and the look it says drawn.
    const late = await missed(vice, L);
    let lit = 0, was = w.cams.clock;
    for (let i = 1; i <= CAMS.PERIOD; i++) {
      await pass(vice, L, w, 0, `standing, ${i} frames`);
      const [shown, clock] = await vice.read(F['cams.shown'], 2, 'ram01');
      assert.equal(clock, (was + 1) % CAMS.PERIOD, `the clock a frame on, ${i} frames`);
      assert.equal(shown, clock < CAMS.LIT_FOR ? CAMS.LIT : CAMS.UNLIT, `lit for the first 34 of the 100, ${i} frames`);
      assert.deepEqual([...(await vice.read(L.CAMS_GLYPHS, 16))], [...assets128.looks.subarray(shown, shown + 16)], `drawn, ${i} frames`);
      lit += shown === CAMS.LIT;
      was = clock;
    }
    assert.equal(lit, CAMS.LIT_FOR, 'lit 34 of 100 frames');
    assert.equal(await missed(vice, L) - late, 0, 'no frame was late');
    // The picture lit and unlit, a camera of each on the screen of the city (sprites and all).
    for (const look of [CAMS.LIT, CAMS.UNLIT]) {
      for (let i = 1; w.cams.shown !== look; i++) await pass(vice, L, w, 0, `waiting for the look ${look}, ${i} frames`);
      await assertPicture(vice, L, w, look === CAMS.LIT ? 'the camera lit' : 'the camera unlit');
      if (look === CAMS.LIT) await screenshot(vice, 'screenshot-c128-cam.png');
      await pass(vice, L, w, 0, 'after the picture');
    }
  }));

test('classic: the cameras\' characters are the pavement, a camera left drawn is put back, and the city is the C64\'s', () =>
  run(false, async (vice, w) => {
    assert.equal((await vice.read(F['cams.shown'], 1, 'ram01'))[0], CAMS.NONE, 'the pavement drawn');
    assert.deepEqual(await onScreen(vice, w), { char: CAM_CHARS[0], colour: RED_MULTI }, 'the same character there');
    assert.deepEqual(await screenMismatches(vice, w.cam.x, w.cam.y, L, assets128), [], "the screen: Sleazeburg128's city");
    const clock = w.cams.clock;
    for (let i = 1; i <= 10; i++) await pass(vice, L, w, 0, `standing, ${i} frames`);
    assert.equal(w.cams.clock, clock, 'the clock stands still');
    // As a game on modern may leave it: the camera lit. The next frame puts the pavement back.
    await vice.write(F['cams.shown'], [CAMS.LIT], 'ram01');
    await vice.write(L.CAMS_GLYPHS, [...assets128.looks.subarray(CAMS.LIT, CAMS.LIT + 16)], 'ram00');
    w.cams.shown = CAMS.LIT;
    await pass(vice, L, w, 0, 'a camera left lit');
    assert.deepEqual(w.cams.glyphs, [...assets128.chars.subarray(CAM_CHARS[0] * 8, CAM_CHARS[0] * 8 + 16)], 'the pavement again');
    await assertPicture(vice, L, w, 'on classic');
    assert.deepEqual(await pictureMismatches(vice, w.cam.x, w.cam.y, w.sprites(), assets), [], "the picture: the C64's city");
  }));
