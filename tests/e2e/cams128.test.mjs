// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the GAGGLE cameras in Sleazeburg128 (src/cams.asm, tools/cams.mjs): on modern, set on the
// title page as a player sets it, each camera's character shows it black on a dark grey pole at its corner of the
// crossing, its light red for 34 frames in each 100; the camera whose sight has the player sees them, holds their
// heat while it does, and reports a car driven past it too fast: a crime, half again as it sees it, the next
// police car at once, its kind flashing and a line. On classic the same characters are the pavement, no camera
// sees, and the city looks as the C64's. The real program in x128, the models held to it frame by frame
// (cams-model.mjs, and on modern the driver assistance's: assist-model.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOY, ROOT } from './vice.mjs';
import { MAP_SIZE, ROWS, assemble, assets, assets128, frontScreen, pictureMismatches, readPanel, screenMismatches, withProgram } from './game.mjs';
import { World, assertPicture, missed, pass, putCar, putOnFoot } from './play.mjs';
import { CAMS, CAM_AT, camSeeing } from './cams-model.mjs';
import { H, putHeat } from './heat-model.mjs';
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
// Which camera that is in the list, and so which sees STAND; further south, a place on the pavement none sees; and
// the middle of the street west of the crossing, where a car driving east comes into its sight.
const SEER = CAM_AT.findIndex((c) => c.x === CAM.x && c.y === CAM.y), AWAY = { x: 230, y: 340 }, ROAD = { x: 40, y: 208 };
// The cameras' lines (src/assist.asm's SAID_CAM) by the driver assistance model's names for them (assist-model.mjs).
const CAM_SAID = {
  'CAM 3,000': 'GAGGLE CAM: SHARED WITH 3,000 AGENCIES', 'CAM COPS': 'GAGGLE CAM SAW THAT. SO DID THE COPS.',
  'CAM SMILE': 'GAGGLE CAM: SMILE. THIS IS EVIDENCE.', 'CAM SIDE': 'GAGGLE CAM: YOUR GOOD SIDE, REPORTED',
  'CAM SOLD': 'GAGGLE CAM: CRIME LOGGED. AND SOLD.', 'CAM 64': 'GAGGLE CAM: TRENDING AT PRECINCT 64',
};

/**
 * The game on modern (D pressed on the title page for one of its reads, as riders128.test.mjs) or classic (fire),
 * the player then on foot at STAND, or with `drive` still in their car.
 */
const run = (modern, body, { drive = false } = {}) =>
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
    const w = new World({ honk: false, traffic: { spawn: false }, ...(modern ? { assist: F } : { cams: { F, modern } }) });
    await pass(vice, L, w, 0, 'first');
    if (!drive) {
      await putOnFoot(vice, L, w, STAND.x, STAND.y, 0);
      for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `put on foot, frame ${i}`);
    }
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
  assert.ok(SEER >= 0, 'in the list');
  assert.equal(camSeeing(STAND.x, STAND.y), SEER, 'it sees STAND');
  assert.equal(camSeeing(AWAY.x, AWAY.y), CAMS.NONE_SEES, 'none sees AWAY');
  let x = ROAD.x;
  while (camSeeing(x, ROAD.y) === CAMS.NONE_SEES && x < CAM.x) x++;
  assert.equal(camSeeing(x, ROAD.y), SEER, `the road seen from ${x}, by that camera`);
  assert.ok(x - ROAD.x >= 80, 'room to drive faster than SPEEDING first');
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
      const [shown, other, clock] = await vice.read(F['cams.shown'], 3, 'ram01');
      assert.equal(clock, (was + 1) % CAMS.PERIOD, `the clock a frame on, ${i} frames`);
      assert.equal(other, shown, `kind B's look as kind A's, ${i} frames`);
      assert.equal(shown, clock < CAMS.LIT_FOR ? CAMS.LIT : CAMS.UNLIT, `lit for the first 34 of the 100, ${i} frames`);
      assert.deepEqual([...(await vice.read(L.CAMS_GLYPHS, 16))], [...assets128.looks.subarray(shown, shown + 16)], `drawn, ${i} frames`);
      lit += shown === CAMS.LIT;
      was = clock;
    }
    assert.equal(lit, CAMS.LIT_FOR, 'lit 34 of 100 frames');
    assert.equal(await missed(vice, L) - late, 0, 'no frame was late');
    // The picture lit and unlit, a camera of each on the screen of the city (sprites and all).
    for (const look of [CAMS.LIT, CAMS.UNLIT]) {
      for (let i = 1; w.cams.shown[0] !== look; i++) await pass(vice, L, w, 0, `waiting for the look ${look}, ${i} frames`);
      await assertPicture(vice, L, w, look === CAMS.LIT ? 'the camera lit' : 'the camera unlit');
      if (look === CAMS.LIT) await screenshot(vice, 'screenshot-c128-cam.png');
      await pass(vice, L, w, 0, 'after the picture');
    }
  }));

test('classic: the cameras\' characters are the pavement, a camera left drawn is put back, and the city is the C64\'s', () =>
  run(false, async (vice, w) => {
    assert.deepEqual([...(await vice.read(F['cams.shown'], 2, 'ram01'))], [CAMS.NONE, CAMS.NONE], 'the pavement drawn');
    assert.equal((await vice.read(L['status.CAM_SEES'], 1))[0], CAMS.NONE_SEES, 'no camera sees them');
    assert.deepEqual(await onScreen(vice, w), { char: CAM_CHARS[0], colour: RED_MULTI }, 'the same character there');
    assert.deepEqual(await screenMismatches(vice, w.cam.x, w.cam.y, L, assets128), [], "the screen: Sleazeburg128's city");
    const clock = w.cams.clock;
    for (let i = 1; i <= 10; i++) await pass(vice, L, w, 0, `standing, ${i} frames`);
    assert.equal(w.cams.clock, clock, 'the clock stands still');
    // As a game on modern may leave it: the camera lit. The next frame puts the pavement back.
    await vice.write(F['cams.shown'], [CAMS.LIT, CAMS.LIT], 'ram01');
    await vice.write(L.CAMS_GLYPHS, [...assets128.looks.subarray(CAMS.LIT, CAMS.LIT + 16)], 'ram00');
    w.cams.shown = [CAMS.LIT, CAMS.LIT];
    await pass(vice, L, w, 0, 'a camera left lit');
    assert.deepEqual(w.cams.glyphs, [...assets128.chars.subarray(CAM_CHARS[0] * 8, CAM_CHARS[0] * 8 + 16)], 'the pavement again');
    await assertPicture(vice, L, w, 'on classic');
    assert.deepEqual(await pictureMismatches(vice, w.cam.x, w.cam.y, w.sprites(), assets), [], "the picture: the C64's city");
  }));

test('modern: the camera at the crossing sees the player on its pavement, and while it does their heat does not cool', () =>
  run(true, async (vice, w) => {
    assert.equal(w.cams.sees, SEER, 'seen standing there');
    assert.equal((await vice.read(L['status.CAM_SEES'], 1))[0], SEER, "in the program's CAM_SEES");
    await putHeat(vice, L, w.heat, { level: 1, points: H.LEVELS[1], cool: 100 });
    for (let i = 1; i <= 5; i++) {
      await pass(vice, L, w, 0, `watched, ${i} frames`);
      assert.equal(w.heat.cool, CAMS.COOL, `the time to cool afresh, ${i} frames`);
    }
    await putOnFoot(vice, L, w, AWAY.x, AWAY.y, 0);
    for (let i = 1; i <= 5; i++) await pass(vice, L, w, 0, `out of sight, ${i} frames`);
    assert.equal(w.cams.sees, CAMS.NONE_SEES, 'no camera sees them there');
    assert.ok(w.heat.cool <= CAMS.COOL - 5, `cooling again (${w.heat.cool})`);
    assert.equal(w.heat.level, 1, 'the heat as it was');
  }));

test('modern: a car driven past the camera too fast is a crime it sees: half again, the police hurried, its kind flashing, a line', () =>
  run(true, async (vice, w) => {
    await putCar(vice, L, w, ROAD.x, ROAD.y, 0); // (facing east)
    await vice.write(L['police.chase_wait'], [200]); // (the next police car not for a while)
    w.traffic.chaseWait = 200;
    await pass(vice, L, w, 0, 'put on the road');
    let frame = 0;
    while (!w.cams.crime && frame++ < 100) await pass(vice, L, w, JOY.UP, `driving east, ${frame} frames`);
    assert.equal(w.cams.crime, CAMS.RECKLESS, `seen too fast, ${frame} frames in`);
    assert.equal(w.cams.sees, SEER, 'by the camera at the crossing');
    assert.ok(w.car.x >> 8 < CAM.x, `before the crossing (${w.car.x >> 8})`);
    assert.equal(w.heat.points, 0, 'the crime added at the end of the next pass');
    assert.ok(w.traffic.chaseWait > 0, 'the police not hurried yet');
    await pass(vice, L, w, 0, 'the crime added');
    assert.equal(w.cams.crime, 0, 'added');
    assert.equal(w.heat.points, CAMS.RECKLESS + CAMS.RECKLESS / 2, 'half again: the camera saw it');
    assert.equal(w.traffic.chaseWait, 0, 'the next police car at once');
    assert.deepEqual(w.cams.flashing, [CAMS.FLASH - 1, 0], "kind A's flashing");
    assert.ok(w.assist.said in CAM_SAID, `a camera's line (${w.assist.said})`);
    assert.equal(w.cams.lineWait, CAMS.SAY_GAP - 1, 'and no other for 6 seconds');
    const said = w.assist.said;
    await pass(vice, L, w, 0, 'the line on the panel');
    assert.equal((await readPanel(vice))[2], CAM_SAID[said], 'the line');
    // Still in its sight, still too fast: once in 4 seconds.
    for (let i = 1; i <= 10; i++) await pass(vice, L, w, JOY.UP, `on east, ${i} frames`);
    assert.equal(w.heat.points, CAMS.RECKLESS + CAMS.RECKLESS / 2, 'no more');
    assert.ok(w.cams.sawWait[SEER] > 0, 'the camera waits');
  }, { drive: true }));
