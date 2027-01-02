// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the GAGGLE cameras in Sleazeburg128 (src/cams.asm, tools/cams.mjs).
//
// On modern, set on the title page as a player sets it, each camera's character shows it black on a dark grey pole
// at its corner of the crossing, its light red for 34 frames in each 100. The camera whose sight has the player sees
// them, holds their heat while it does, and reports a car driven past it too fast: a crime, half again as it sees
// it, the next police car at once, its kind flashing and a line. It can be shot or driven into, which is a crime as
// well: it beeps, goes down for 2 minutes, and comes back up once it is off screen. On classic the same characters
// are the pavement, no camera sees, and the city looks as the C64's.
//
// The real program runs in x128, the models held to it frame by frame (cams-model.mjs, and on modern the driver
// assistance's: assist-model.mjs). Nearly every test plays at one camera, SEER, at the crossing
// of the first avenue and street.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOY, ROOT } from './vice.mjs';
import { MAP_PIXELS, MAP_SIZE, ROWS, assemble, assets, assets128, frontScreen, pictureMismatches, readPanel, screenMismatches, screenText, withProgram } from './game.mjs';
import { BUSTED, HURT, WAKE_CAR, World, assertPicture, missed, pass, putCar, putOnFoot, putTrafficCar } from './play.mjs';
import { CAMS, CAM_AT, camSeeing } from './cams-model.mjs';
import { SOUND } from './assist-model.mjs';
import { H, putHeat } from './heat-model.mjs';
import { P, setRiders } from './people-model.mjs';
import { PALETTE, readPng, title128, writePng } from '../../tools/picture.mjs';
import { CAM_CHARS, CAM_TILES, RED_MULTI } from '../../tools/cams.mjs';

// ---------- the set-up ----------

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
// And theirs on tampering and on going down (SAID_TAMPER, SAID_DOWN).
const TAMPER_SAID = {
  'CAM HELP': 'GAGGLE CAM: TAMPERING DETECTED. HELP!', 'CAM LOGGED': 'GAGGLE CAM: THIS INCIDENT IS LOGGED!',
  'CAM CLOUD': 'GAGGLE CAM: YOU CANNOT DELETE THE CLOUD',
};
const DOWN_SAID = {
  'CAM PRIVACY': 'GAGGLE CAM OFFLINE. PRIVACY, BRIEFLY.', 'CAM PIGEON': 'GAGGLE CAM DOWN. A PIGEON APPLAUDS.',
  'CAM 404': 'GAGGLE CAM: 404 CRIME NOT FOUND', 'CAM GEESE': 'GAGGLE CAM DOWN. THE GEESE APPROVE.',
};

// The pavement south of the next street, where the window is far enough south for the camera to be over 40 pixels
// off screen (a camera down comes back up there); and on the pavement south of the camera, a car's start to drive
// north into it.
const GONE = { x: 230, y: 372 }, RUN_UP = { x: 230, y: 340 };
const NORTH = 0xc000; // (an angle: 1/65536 of a turn)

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

/**
 * Camera x's frames of alarm (`alarm`) or down (`down`) set to n, in bank 1 and the model, and the list of those
 * alarmed or down with it: to get on in a test.
 */
async function setCam(vice, w, what, x, n) {
  if (what === 'alarm') await vice.write(F['cams.alarm'] + x, [n], 'ram01');
  else {
    await vice.write(F['cams.down_lo'] + x, [n & 255], 'ram01');
    await vice.write(F['cams.down_hi'] + x, [n >> 8], 'ram01');
  }
  const c = w.cams;
  c[what][x] = n;
  if (c.alarm[x] || c.down[x]) {
    if (!c.troubles.includes(x)) c.troubles.push(x);
  } else c.troubles = c.troubles.filter((i) => i !== x);
  await vice.write(F['cams.troubled'], [c.troubles.length, ...c.troubles], 'ram01');
}

/**
 * The cameras' characters as drawn, against each kind's look in the model: a look is the two kinds' characters,
 * kind A's first.
 */
async function drawn(vice, w, what) {
  const [a, b] = w.cams.shown, want = [...assets128.looks.subarray(a, a + 8), ...assets128.looks.subarray(b + 8, b + 16)];
  assert.deepEqual([...(await vice.read(L.CAMS_GLYPHS, 16))], want, what);
}

/** Each beep the cameras' alarms ask the driver assistance's sounds for (a warble), in the model, from now. */
function beeps(w) {
  const sound = w.assist.sound, warble = sound.warble.bind(sound), heard = [];
  sound.warble = (rate, hi) => (heard.push({ rate, hi }), warble(rate, hi));
  return heard;
}

/** What is on the screen, border and all (384 x 272), as a PNG called `name` in build/ (CI keeps them). */
async function screenshot(vice, name) {
  const d = await vice.display(), wd = 384, ht = 272, rgb = Buffer.alloc(wd * ht * 3);
  for (let y = 0; y < ht; y++) for (let x = 0; x < wd; x++) rgb.set(PALETTE[d.at(24 - 32 + x, 51 - 35 + y) & 15], (y * wd + x) * 3);
  writeFileSync(join(ROOT, 'build', name), writePng(wd, ht, rgb));
}

// ---------- how they look ----------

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

// ---------- what they see ----------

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

test('modern: sight looks only at the cameras whose squares reach the player\'s column of 256 pixels, as init lists them', () =>
  run(true, async (vice) => {
    // Column h holds, after a $ff and in the list's order, each camera whose square [ox, ox + SIDE) reaches it.
    const cols = Math.ceil(MAP_PIXELS / 256), want = [], last = [];
    for (let h = 0; h < cols; h++) {
      want.push(0xff);
      CAM_AT.forEach((c, i) => {
        const hi = c.ox >> 8;
        if (hi === h || (((hi + 1) & 255) === h && (c.ox & 255) > 256 - CAMS.SIDE)) want.push(i);
      });
      last.push(want.length - 1);
    }
    assert.deepEqual([...(await vice.read(F['cams.col_last'], cols, 'ram01'))], last, "each column's last");
    assert.deepEqual([...(await vice.read(F['cams.col_cams'], want.length, 'ram01'))], want, 'the lists');
    // and every camera whose square reaches a column is in its list (the lists miss none sight should see)
    for (let h = 0; h < cols; h++) {
      const has = want.slice(last[h - 1] + 1 || 0, last[h] + 1);
      CAM_AT.forEach((c, i) => {
        const from = c.ox >= 0x8000 ? c.ox - 0x10000 : c.ox;
        if (from < 256 * (h + 1) && from + CAMS.SIDE > 256 * h) assert.ok(has.includes(i), `camera ${i} in column ${h}`);
      });
    }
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

// ---------- tampering, and back up ----------
// A camera shot or driven into alarms, beeping and blind, and then is down, until its time is over and it is off
// screen, or a new game starts.

test('modern: a bullet in a camera tampers with it: a crime, the police hurried, a line, and it is blind while it beeps, high and low', () =>
  run(true, async (vice, w) => {
    await putOnFoot(vice, L, w, STAND.x, STAND.y, 6); // (facing north, at the camera)
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `facing north, frame ${i}`);
    await vice.write(L['status.ammo'], [3]);
    w.pickups.ammo = 3;
    await vice.write(L['police.chase_wait'], [200]);
    w.traffic.chaseWait = 200;
    await pass(vice, L, w, 0, 'armed');
    assert.equal(w.cams.sees, SEER, 'seen by the camera');
    const heard = beeps(w);
    await pass(vice, L, w, JOY.FIRE, 'the shot');
    assert.ok(w.people.bullets.some((b) => b.ticks && !b.own), 'a bullet');
    let frame = 0;
    while (!w.cams.alarm[SEER] && frame++ < 20) await pass(vice, L, w, 0, `the bullet flies, ${frame} frames`);
    assert.ok(w.cams.alarm[SEER] > 0, `the camera tampered with, ${frame} frames on`);
    assert.ok(w.people.bullets.every((b) => !b.ticks), 'the bullet spent on it');
    assert.equal(w.cams.crime, CAMS.TAMPERING, 'a crime for 4');
    assert.ok(w.assist.said in TAMPER_SAID, `a line of tampering (${w.assist.said})`);
    const blind = camSeeing(STAND.x, STAND.y, (x) => x === SEER);
    assert.equal(w.cams.sees, blind, 'the camera does not see while it beeps');
    assert.notEqual(blind, SEER);
    const points = w.heat.points, said = w.assist.said;
    await pass(vice, L, w, 0, 'the crime added');
    assert.equal(w.heat.points - points, CAMS.TAMPERING + (blind === CAMS.NONE_SEES ? 0 : CAMS.TAMPERING / 2), '4 heat');
    assert.equal(w.traffic.chaseWait, 0, 'the next police car at once');
    await pass(vice, L, w, 0, 'the line on the panel');
    assert.equal((await readPanel(vice))[2], TAMPER_SAID[said], 'the line');
    // The alarm: a beep at once, then high and low in turn every 8 and 7 frames, its look lit with the high ones.
    assert.equal(w.cams.view[0], SEER, "kind A's camera on screen: this one");
    assert.equal(heard[0]?.hi, 1, 'a high beep at once');
    assert.equal(w.cams.shown[0], CAMS.LIT, 'lit with the beep');
    await drawn(vice, w, 'drawn lit');
    let lit = 0, all = 0;
    for (frame = 1; w.cams.alarm[SEER] && frame <= CAMS.WAIL; frame++) {
      await pass(vice, L, w, 0, `alarmed, ${frame} frames`);
      if (!w.cams.alarm[SEER]) break;
      assert.equal(w.cams.shown[0], w.cams.hi[SEER] ? CAMS.LIT : CAMS.UNLIT, `lit when high, ${frame} frames`);
      assert.equal(w.cams.sees, blind, `blind, ${frame} frames`);
      lit += w.cams.hi[SEER], all++;
    }
    assert.ok(lit > all / 3 && lit < (all * 2) / 3, `lit about half the time (${lit} of ${all})`);
    assert.ok(heard.length >= 18 && heard.length <= 21, `a beep every 7 or 8 frames for 3 seconds (${heard.length})`);
    assert.ok(heard.every((b, i) => b.hi === (i & 1 ? 0 : 1) && b.rate > 0), 'high and low in turn, heard');
    assert.ok(w.assist.sound.cueAt === 0 || w.assist.sound.cueAt >= SOUND.WARBLE_AT, 'the warble, or done');
    // Down, with a line.
    assert.ok(w.cams.down[SEER] > CAMS.FIX - 10, `down for 2 minutes (${w.cams.down[SEER]})`);
    for (let i = 1; i <= 2 && !(w.assist.said in DOWN_SAID); i++) await pass(vice, L, w, 0, `down, ${i} frames`);
    assert.ok(w.assist.said in DOWN_SAID, `a line of going down (${w.assist.said})`);
    assert.equal(w.cams.shown[0], CAMS.DOWN, 'its look: down');
    await drawn(vice, w, 'drawn down');
    assert.equal(w.cams.sees, blind, 'blind while down');
    await assertPicture(vice, L, w, 'the camera down');
    await screenshot(vice, 'screenshot-c128-cam-down.png');
    await pass(vice, L, w, 0, 'after the picture');
  }));

test('modern: a car driven into a camera fast enough tampers with it, once', () =>
  run(true, async (vice, w) => {
    // On the pavement south of it, driving north into it: fast enough, the camera's foot in the car's body.
    await putCar(vice, L, w, RUN_UP.x, RUN_UP.y, NORTH);
    await vice.write(L['police.chase_wait'], [200]);
    w.traffic.chaseWait = 200;
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `in the car, ${i} frames`);
    let frame = 0;
    while (!w.cams.alarm[SEER] && frame++ < 150) await pass(vice, L, w, JOY.UP, `driving north, ${frame} frames`);
    assert.ok(w.cams.alarm[SEER] > 0, `the camera tampered with, ${frame} frames in`);
    const y = w.car.y >> 8;
    assert.ok(Math.abs(y - CAM.y) <= CAMS.NEAR, `at the camera (${y})`);
    for (let i = 1; i <= 2 && w.heat.points < CAMS.TAMPERING; i++) await pass(vice, L, w, JOY.UP, `on, ${i} frames`);
    assert.ok(w.heat.points >= CAMS.TAMPERING, `the crime added (${w.heat.points})`);
    assert.equal(w.traffic.chaseWait, 0, 'the police hurried');
    // On through it: alarmed already, so no more.
    for (let i = 1; i <= 10; i++) await pass(vice, L, w, JOY.UP, `through it, ${i} frames`);
    assert.equal(w.cams.pending, 0, 'tampered with once');
  }, { drive: true }));

test('modern: a camera down comes back up once its time is over and it is off screen', () =>
  run(true, async (vice, w) => {
    // Its time over (2 minutes, cut short), it waits to be off screen.
    await setCam(vice, w, 'down', SEER, 3);
    for (let i = 1; i <= 5; i++) await pass(vice, L, w, 0, `down, ${i} frames`);
    assert.equal(w.cams.down[SEER], 1, 'over, but on screen');
    assert.equal(w.cams.shown[0], CAMS.DOWN, 'still down');
    await drawn(vice, w, 'drawn down');
    assert.notEqual(w.cams.sees, SEER, 'blind');
    await putOnFoot(vice, L, w, GONE.x, GONE.y, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `gone south, ${i} frames`);
    assert.equal(w.cams.down[SEER], 0, 'back up');
    await putOnFoot(vice, L, w, STAND.x, STAND.y, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `back, ${i} frames`);
    assert.equal(w.cams.sees, SEER, 'it sees again');
    assert.equal(w.cams.shown[0], w.cams.clock < CAMS.LIT_FOR ? CAMS.LIT : CAMS.UNLIT, 'and looks as it did');
    await drawn(vice, w, 'drawn as it was');
  }));

test('modern: a new game after jail puts every camera back up, as the browser places them afresh', () =>
  run(true, async (vice, w) => {
    // The camera that sees STAND down for a while; another alarmed, and down after it (with its beeps and line).
    const OTHER = SEER ? 0 : 1, THIRD = SEER > 1 ? 1 : 2;
    await setCam(vice, w, 'down', SEER, 5000);
    await setCam(vice, w, 'alarm', OTHER, 10);
    // Busted with no money (police.test.mjs's copNear): jail, the game over.
    w.money = 0;
    await vice.write(L['status.money'], [0, 0, 0]);
    await putOnFoot(vice, L, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `put there, ${i} frames`);
    const cop = await putTrafficCar(vice, L, w, 0, { x: 230, y: 24, dir: 2, cruise: 0, col: 1 });
    cop.cop = 1;
    await vice.write(L['police.cop'], [1]);
    await putHeat(vice, L, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    let i = 0;
    while (w.downKind !== 'jail' && i < 400) await pass(vice, L, w, 0, `the officer comes, ${++i} frames`);
    assert.equal(w.downKind, 'jail', `busted, and jail (${i} frames)`);
    // The banner's lines, which bank 1 writes on the screen shown.
    const shown = screenText(await vice.read((await vice.read(L['video.front'], 1))[0] ? L.SCREEN_B : L.SCREEN_A, 6 * 40));
    for (const line of ['BUSTED AND BROKE', 'NO MONEY. NO BAIL. NO LAWYER.', 'THE SYSTEM WORKS. FOR SOMEBODY.', 'FIRE: NEW GAME']) assert.ok(shown.includes(line), `${line} in ${shown}`);
    for (i = 1; i <= BUSTED.DOWN + 10; i++) await pass(vice, L, w, 0, `in jail, ${i} frames`);
    assert.equal((await vice.read(L['police.paused'], 1))[0], 1, 'waiting for fire');
    assert.deepEqual(w.cams.troubles, [SEER, OTHER], 'two down');
    assert.ok(w.cams.down[SEER] > 0 && w.cams.down[OTHER] > 1 && !w.cams.alarm[OTHER], 'down, after the alarm');
    // A report's wait on a third, and the wait for another line.
    await vice.write(F['cams.saw_wait'] + THIRD, [150], 'ram01');
    w.cams.sawWait[THIRD] = 150;
    await vice.write(F['cams.line_wait'], [1000 & 255, 1000 >> 8], 'ram01');
    w.cams.lineWait = 1000;
    // The player's car as the jail left it, not as a game starts: a stolen police car's, with emergency braking and
    // lane assist, its alarm going and its hazard lights lit.
    const n = w.traffic.n;
    await vice.write(L['radio.assist'] + n, [0x41]);
    await vice.write(L['radio.alarm_car'], [n, 1]);
    await vice.write(L.HAZARD_LIT, [1]);
    await vice.write(F['sounds.drawn'] + 1, [1], 'ram01'); // (bank 1's copy: the program writes HAZARD_LIT on a change)
    Object.assign(w.car, { assist: 0x41 });
    Object.assign(w.traffic, { alarmCar: n, carCop: 1 });
    Object.assign(w.assist.sound, { lit: 1, frameLit: 1 });
    // Fire: a new game, every camera up and working (pass compares bank 1's bytes with the model's).
    await pass(vice, L, w, JOY.FIRE, 'fire: a new game');
    assert.equal(w.downKind, null, 'a new game');
    for (const k of ['alarm', 'down', 'sawWait']) assert.ok(w.cams[k].every((n) => n === 0), `no ${k}`);
    assert.deepEqual(w.cams.troubles, [], 'none down');
    assert.ok(w.cams.lineWait <= CAMS.SAY_GAP, 'a line free (unless one sees the player now)');
    // As a game starts (mselin/Sleazeburg64#228, #225): on foot at the hospital, the car parked beside it with
    // no driver assistance, and the last car's alarm gone (pass compares the program's with the model's).
    const last = w.traffic.n - 1;
    assert.deepEqual([w.player.on, w.player.x >> 8, w.player.y >> 8, w.car.px, w.car.py], [1, ...HURT.HOSPITAL, ...WAKE_CAR.at], 'at the hospital, the car beside it');
    assert.deepEqual([w.traffic.mine, w.traffic.assist[last], w.traffic.alarmCar], [last, 0, 0xff], 'parked, no driver assistance, no alarm');
    assert.equal(w.assist.sound.frameLit, 0, 'no hazard lights');
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `the new game, ${i} frames`);
    await assertPicture(vice, L, w, 'the new game, at the start');
    await pass(vice, L, w, 0, 'the new game, after the picture'); // (assertPicture stops partway into a pass)
    await putOnFoot(vice, L, w, STAND.x, STAND.y, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `at the camera, ${i} frames`);
    assert.equal(w.cams.sees, SEER, 'it sees again');
    await drawn(vice, w, 'drawn up');
  }));
