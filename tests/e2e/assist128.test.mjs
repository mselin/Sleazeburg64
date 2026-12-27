// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of Sleazeburg128's driver assistance on modern (the design's "Cursed driver assistance";
// src/assist.asm in bank 1, src/dial.asm in bank 0), set to modern on the title page as a player sets it.
//
// The real program runs in x128, the models held to it frame by frame (play.mjs; assist-model.mjs and
// brakes-model.mjs, with car-model.mjs, traffic-model.mjs and foot-model.mjs). On classic there is no driver
// assistance: c128.test.mjs.
//
// A car can have three kinds, a part of this file each:
//
// - Anti-theft: every police car has it, and one car in five else. 10 to 25 seconds after the player takes one it
//   stops the car for good, with its message, and getting back in, the immobiliser says no. It sets off the car's
//   alarm and its hazard lights too, which have the last two parts.
// - Lane assist: one car in five that is not a police car. Driven forward fast enough, every 5 to 15 seconds it
//   takes the wheel for 40 frames, with its message.
// - Emergency braking: one car in four that is not a police car. Driven at something it sees in time, a person or a
//   car (always seen if moving, about one time in three if not) or a wall, it brakes to a stop short of it, with its
//   message, and the gas held that way does nothing till let go of.
//
// Between lane assist and emergency braking, one long drive counts how many of the cars that come have which.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOY, ROOT } from './vice.mjs';
import { CAR_SPRITE, assemble, readPanel, withProgram } from './game.mjs';
import { World, assertPicture, missed, pass, putCar, putOnFoot, putTrafficCar } from './play.mjs';
import { P, putPerson, setRiders } from './people-model.mjs';
import { HAZARD, Rnd, hazardBitmap } from './traffic-model.mjs';
import { SOUND, pitch } from './assist-model.mjs';
import { B } from './brakes-model.mjs';
import { DAMAGE } from './damage-model.mjs';
import { C, box, direction16 } from './car-model.mjs';
import { readPng, title128 } from '../../tools/picture.mjs';

// ---------- the set-up ----------

const THEFT = 'ANTI-THEFT ENGAGED: ENGINE IMMOBILISED', NO = 'THE IMMOBILISER SAYS NO', LANE = 'CURSED LANE ASSIST TOOK OVER';
const BRAKE = 'EMERGENCY BRAKING ENGAGED', LIFT = 'LIFT OFF THE GAS, THEN PRESS AGAIN';
const HINT_CAR = 'FIRE: HANDBRAKE. STANDING STILL: GET OUT';
const NORTH = 192 << 8, SOUTH = 64 << 8; // the car's angles, facing up and down the map
// assist.seed for the looks at something standing: the next two see it (33 and 89, below B.STILL), or the next
// does not (129).
const SEEN = [0x80, 0x01], UNSEEN = [0x01, 0x00];

// The title picture as the build makes it (Makefile), for the title page the game starts with.
writeFileSync(join(ROOT, 'build/title128.bin'),
  title128(readPng(readFileSync(join(ROOT, 'assets/title-sunset.png'))), readFileSync(join(ROOT, 'music/sunset.txt'), 'utf8')).bin);

/** Sleazeburg128 built with `defs`: L the game's labels, F the whole program's (bank 1's among them). */
function build(dir, defs) {
  const game = assemble(`${dir}/game`, { defs: { TITLE: 1, C128: 1, HONK: 0, ...defs } });
  const file = assemble(`${dir}/sleazeburg128`, {
    source: 'src/c128.asm', include: [`build/e2e/${dir}`], defs: { GAME_FILE: '"game.prg"', GAME_LABELS: '"game.labels.txt"' },
  });
  return { L: game.labels, F: file.labels, prg: file.prg };
}

// With no traffic but what a test puts there, and with it.
const quiet = build('assist128', { SPAWN: 0 });
const busy = build('assist128-traffic', {});

const CIA1_PORT_B = 0xdc01, CIA1_DDR_B = 0xdc03, D_ROW = 0x04; // D: the keyboard's column 2 (port A), row 2 (port B)
const RIDER_COL = 0xff; // people.RIDER_COL: modern's riders' colour (a constant: not in the labels)

/** The row of the panel the messages are on. */
const hint = async (vice) => (await readPanel(vice))[2];

/** The SID's voice 3 as the program left it: frequency, control register, attack and decay, sustain and release. */
async function voice3(vice) {
  const s = await vice.read(0xd40e, 7);
  return { f: s[0] | (s[1] << 8), ctrl: s[4], ad: s[5], sr: s[6] };
}

/**
 * The frames of `heard` (voice3's, a pass each) with the gate on, as [frequency, control, attack and decay, sustain
 * and release].
 */
const gates = (heard) => heard.filter((v) => v.ctrl & 1).map((v) => [v.f, v.ctrl, v.ad, v.sr]);
/** Run `body` on a game set to modern on the title page (D, then fire: as riders128.test.mjs), with its models. */
const run = ({ L, F, prg }, spawn, body) =>
  withProgram(prg, async (vice) => {
    await vice.runTo(L['title_page.got_keys']);
    await vice.write(CIA1_PORT_B, [~D_ROW & 0xff]);
    await vice.write(CIA1_DDR_B, [D_ROW]);
    await vice.runTo(L['title_page.got_keys']);
    await vice.write(CIA1_DDR_B, [0]);
    await vice.write(CIA1_PORT_B, [0xff]);
    await vice.joystick(JOY.FIRE);
    await vice.runTo(L.ready);
    await vice.joystick(0);
    assert.equal((await vice.read(RIDER_COL))[0], P.SCOOTER, 'modern');
    setRiders(true);
    const w = new World({ honk: false, traffic: { spawn }, assist: F });
    await pass(vice, L, w, 0, 'first');
    await body(vice, w, L, F);
  }, { machine: 'c128' });

async function hold(vice, L, w, bits, frames, what) {
  for (let i = 1; i <= frames; i++) await pass(vice, L, w, bits, `${what}, frame ${i}`);
}

/** Fire with the stick centred, held on into the next pass if it is pressed in one of colour memory (#205). */
async function press(vice, L, w, what) {
  await pass(vice, L, w, 0, `before ${what}`);
  const busy = w.cam.busy;
  await pass(vice, L, w, JOY.FIRE, what);
  if (busy) await pass(vice, L, w, JOY.FIRE, `${what}, held into the next frame`);
}

/** A car with no driver in place `i`, as the player leaves one, with driver assistance `assist`. */
async function putLeftCar(vice, L, w, i, at, assist) {
  await putTrafficCar(vice, L, w, i, { ...at, cruise: 0, col: 3, wreck: 1 });
  await vice.write(L['radio.assist'] + i, [assist]);
  w.traffic.assist[i] = assist;
}

/** The forward speed of the player's car, along the way it faces west. */
const westward = (w) => -w.car.vx;

/**
 * The player's car's driver assistance `assist`, and bank 1's random numbers from `seed`, in the program and the
 * models.
 */
async function fit(vice, L, F, w, assist, seed) {
  await vice.write(L['radio.assist'] + w.traffic.n, [assist]);
  w.car.assist = assist;
  await vice.write(F['assist.seed'], seed, 'ram01');
  w.assist.rnd = new Rnd(...seed);
}

/** The player's car put standing at (x, y) facing `angle`, and that pass (a whole new screen: may be late). */
async function putAt(vice, L, w, x, y, angle) {
  await putCar(vice, L, w, x, y, angle);
  await pass(vice, L, w, 0, `put at ${x}, ${y}`);
}

const ahead = (w) => -w.car.vy, astern = (w) => -w.car.vy; // forward facing north; backwards facing south

// ---------- anti-theft ----------

test('anti-theft: the car stops for good at its last step, braking, never backing; the throttle does nothing, and getting back in the immobiliser says no', () =>
  run(quiet, false, async (vice, w, L) => {
    await press(vice, L, w, 'getting out');
    await hold(vice, L, w, JOY.LEFT, 60, 'west, away from their own car');
    const { px, py } = w.player;
    // A car left standing, facing west, two steps from stopping: the next step is the last.
    await putLeftCar(vice, L, w, 1, { x: px - 9, y: py - 8, dir: 2 }, 2);
    await press(vice, L, w, 'getting in');
    assert.equal(w.player.on, 0, 'in');
    assert.equal(w.car.assist, 2, 'its anti-theft came with it');
    await pass(vice, L, w, 0, 'in');
    assert.equal(await hint(vice), HINT_CAR, 'the usual message, the pass after');
    const before = await missed(vice, L);
    let frame = 0;
    while (w.car.assist > 1 && frame++ < 40) await pass(vice, L, w, JOY.UP, `driving west, ${frame}`);
    assert.equal(w.car.assist, 1, `stopped for good, ${frame} frames in`);
    assert.equal(w.assist.said, 'THEFT');
    assert.ok(westward(w) > C.BRAKING, `going faster than BRAKING then (${westward(w)})`);
    await pass(vice, L, w, JOY.UP, 'up held');
    assert.equal(await hint(vice), THEFT, 'its message');
    let braking = 0;
    for (frame = 1; frame <= 60; frame++) {
      const was = westward(w);
      await pass(vice, L, w, JOY.UP, `up held, stopped, ${frame}`);
      assert.ok(westward(w) >= 0 && w.car.vy === 0, `never backing (${w.car.vx}, ${w.car.vy})`);
      if (was > C.BRAKING) braking++, assert.ok(westward(w) < was, 'braking');
    }
    assert.ok(braking > 1, `it braked (${braking} frames)`);
    await hold(vice, L, w, JOY.DOWN, 20, 'down held');
    assert.deepEqual([w.car.vx, w.car.vy], [0, 0], 'down does nothing either');
    await press(vice, L, w, 'getting out');
    assert.equal(w.player.on, 1, 'out');
    assert.equal(w.traffic.assist[w.traffic.mine], 1, 'the car left still stopped for good');
    await press(vice, L, w, 'getting back in');
    assert.equal(w.player.on, 0, 'in again');
    await pass(vice, L, w, 0, 'in again');
    assert.equal(w.assist.said, 'NO');
    assert.equal(await hint(vice), NO, 'the immobiliser says no, and not the usual message');
    await hold(vice, L, w, JOY.UP, 50, 'up held, back in');
    assert.deepEqual([w.car.vx, w.car.vy], [0, 0], 'it still will not go');
    assert.equal(await missed(vice, L) - before, 0, 'no frame was late');
  }));

test('a clean car, on modern, drives as ever; a car counting down keeps its count when left and taken again', () =>
  run(quiet, false, async (vice, w, L) => {
    assert.equal(w.car.assist, 0, 'the first car is clean');
    await hold(vice, L, w, JOY.UP, 100, 'driving');
    assert.equal(w.car.assist, 0);
    await hold(vice, L, w, JOY.DOWN, 60, 'stopping');
    await hold(vice, L, w, 0, 30, 'standing');
    await press(vice, L, w, 'getting out');
    await hold(vice, L, w, JOY.LEFT, 30, 'west');
    const { px, py } = w.player;
    await putLeftCar(vice, L, w, 1, { x: px - 9, y: py - 8, dir: 2 }, 30);
    await press(vice, L, w, 'getting in');
    await hold(vice, L, w, 0, 70, 'sitting in it');
    const left = w.car.assist;
    assert.ok(left < 30 && left > 1, `counting down while the player is in it (${left})`);
    await press(vice, L, w, 'getting out');
    assert.equal(w.traffic.assist[w.traffic.mine], left, 'the count stays with the car');
    await hold(vice, L, w, 0, 70, 'standing by it');
    assert.equal(w.traffic.assist[w.traffic.mine], left, 'and does not count while nobody drives it');
    await press(vice, L, w, 'getting back in');
    assert.equal(w.car.assist, left, 'taken again, as it was');
  }));

// ---------- lane assist ----------

test('lane assist: driven fast, it takes the wheel for 40 frames with its message, whatever the stick says, and rolls the steps to the next time afresh; getting out ends it', () =>
  run(quiet, false, async (vice, w, L, F) => {
    await press(vice, L, w, 'getting out');
    await hold(vice, L, w, JOY.RIGHT, 60, 'east, away from their own car');
    const { px, py } = w.player, at = { x: px + 9, y: py - 8 };
    await putLeftCar(vice, L, w, 1, { ...at, dir: 0 }, 0x80);
    await press(vice, L, w, 'getting in');
    assert.equal(w.player.on, 0, 'in');
    assert.equal(w.car.assist, 0x80, 'lane assist and no anti-theft');
    await pass(vice, L, w, 0, 'in');
    // Two steps left: it takes the wheel at the second step of 16 frames going fast enough.
    await vice.write(F['assist.wait'], [2], 'ram01');
    w.assist.wait = 2;
    const before = await missed(vice, L);
    let frame = 0;
    while (!w.assist.swerve && frame++ < 200) await pass(vice, L, w, JOY.UP, `driving east, ${frame}`);
    assert.equal(w.assist.swerve, 40, `it took the wheel, ${frame} frames in`);
    assert.equal(w.assist.said, 'LANE');
    assert.ok(w.car.vx >= 256, `going at 256 or more (${w.car.vx})`);
    assert.ok(w.assist.pull, 'one way or the other');
    const heard = [await voice3(vice)];
    await pass(vice, L, w, JOY.UP | JOY.RIGHT, 'right held');
    heard.push(await voice3(vice));
    assert.equal(await hint(vice), LANE, 'its message');
    const angle = w.car.angle;
    for (frame = 1; w.assist.swerve; frame++) {
      await pass(vice, L, w, JOY.UP | (frame & 16 ? JOY.LEFT : JOY.RIGHT), `the stick fighting it, ${frame}`);
      if (heard.length < 17) heard.push(await voice3(vice));
    }
    // Its chime on voice 3, the radio held for it: two triangle notes falling, 988 Hz then 784 Hz, in 17 frames.
    assert.deepEqual(gates(heard), [[pitch(988), 0x11, 0x33, 0xf3], [pitch(784), 0x11, 0x34, 0xf4]], 'the chime');
    assert.deepEqual(heard.map((v) => v.ctrl & 1).join(''), '00100001000000000', 'the second note 5 frames after the first');
    assert.ok(heard.every((v) => v.f === pitch(988) || v.f === pitch(784)), 'nothing else on voice 3 meanwhile');
    assert.equal(frame, 40, 'it held the wheel for 40 frames');
    assert.equal(w.assist.pull, 0, 'and let go');
    assert.notEqual(w.car.angle, angle, 'the car turned');
    // The stick steers again, and at the next step going fast enough the steps to the next time are rolled: from
    // where it started, standing and facing east, as the swerve may have left it against a building. (The window
    // moved that far, the program draws a whole new screen: that pass is not counted late.)
    assert.equal(w.assist.wait, 0, 'no steps left');
    const lateBefore = await missed(vice, L) - before;
    await putCar(vice, L, w, at.x, at.y, 0);
    await pass(vice, L, w, 0, 'put back where it started');
    const resumed = await missed(vice, L);
    for (frame = 1; !w.assist.wait && frame <= 100; frame++) await pass(vice, L, w, JOY.UP, `driving on, ${frame}`);
    assert.ok(w.assist.wait >= 15 && w.assist.wait <= 47, `16 to 48 steps rolled, one gone (${w.assist.wait})`);
    for (frame = 1; Math.abs(w.car.vx) + Math.abs(w.car.vy) > 64 && frame <= 150; frame++) await pass(vice, L, w, JOY.DOWN, `stopping, ${frame}`);
    await hold(vice, L, w, 0, 60, 'standing');
    await press(vice, L, w, 'getting out');
    assert.equal(w.player.on, 1, 'out');
    assert.deepEqual([w.assist.wait, w.assist.swerve, w.assist.pull], [0, 0, 0], 'lane assist starts afresh in the next car');
    assert.deepEqual([w.car.hold, w.car.flip], [0, 0], 'and has its hands off the stick');
    assert.equal(w.traffic.assist[w.traffic.mine], 0x80, 'the car left keeps it');
    assert.equal(lateBefore + (await missed(vice, L) - resumed), 0, 'no frame was late');
  }));

// ---------- which cars have which ----------

test('the traffic on modern: every police car has anti-theft, and about one car in five else, 17 to 39 steps; lane assist in about one car in five and emergency braking in one in four, never a police car', () =>
  run(busy, true, async (vice, w, L) => {
    const seen = new Map(); // each car that came, by the frame it came, with its driver assistance
    let seed = 1987, bits = 0;
    const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 16;
    // Late frames counted pass by pass: none, getting out straight after the screen swapped too (#205: in time
    // since the main loop goes on at 2 MHz in the border, #207; and fire pressed in a frame of colour memory
    // now gets out in the next). But for being busted, which the drive runs into: the pass that is, and the one its
    // pause ends in, at the station, which draws the screen afresh (police.test.mjs).
    const late = [];
    for (let frame = 1; frame <= 3000; frame++) {
      if (frame % 12 === 1) bits = [JOY.UP, JOY.UP, JOY.UP | JOY.LEFT, JOY.UP | JOY.RIGHT, JOY.DOWN, 0, JOY.UP, JOY.UP | JOY.FIRE][random() & 7];
      const was = w.traffic.cars.map((c) => c.on && c), wasOn = w.player.on, down = w.paused, before = await missed(vice, L);
      await pass(vice, L, w, bits, `after ${frame} frames`);
      w.traffic.cars.forEach((c, i) => c.on && c !== was[i] && !c.wreck && seen.set(`${frame}:${i}`, { police: c.patrol || c.cop, assist: w.traffic.assist[i] }));
      if (await missed(vice, L) !== before && !down === !w.paused) late.push(`${frame}${!wasOn && w.player.on ? ' (getting out)' : ''}`);
    }
    const cars = [...seen.values()];
    const armed = cars.filter((c) => c.assist & 0x3f), police = cars.filter((c) => c.police), others = cars.filter((c) => !c.police);
    assert.ok(cars.length >= 20, `enough cars came (${cars.length})`);
    for (const c of armed) assert.ok((c.assist & 0x3f) >= 17 && (c.assist & 0x3f) <= 39, `10-25 seconds (${c.assist & 0x3f} steps)`);
    for (const c of police) assert.ok(c.assist & 0x3f, 'every police car has it');
    for (const c of police) assert.ok(!(c.assist & 0x80), 'no police car has lane assist');
    const share = others.filter((c) => c.assist & 0x3f).length / others.length;
    assert.ok(share > 0 && share < 0.5, `some other cars have it, not most (${armed.length} of ${cars.length}, ${police.length} police)`);
    const lane = others.filter((c) => c.assist & 0x80).length / others.length;
    assert.ok(lane > 0 && lane < 0.5, `some other cars have lane assist, not most (${lane.toFixed(2)})`);
    for (const c of police) assert.ok(!(c.assist & 0x40), 'no police car has emergency braking');
    const aeb = others.filter((c) => c.assist & 0x40).length / others.length;
    assert.ok(aeb > 0 && aeb < 0.5, `some other cars have emergency braking, not most (${aeb.toFixed(2)})`);
    assert.deepEqual(late, [], 'no frame was late');
  }));

// ---------- emergency braking ----------
// It looks ahead (backwards when reversing) for something in the way, and brakes in time to stop short. The walls it
// looks at come first, as bank 1 has a table of its own of them. Then each thing it can brake for, what it does not
// see, and a long drive in traffic.

/**
 * Drive with `bits` held until emergency braking engages (at most `most` frames), then on through the braking to
 * the stop, the speed the way it goes (`speed`: w => the speed) never rising and never turning back as a crash
 * would; at the stop, latched that way. What it braked for, and the frames it took.
 */
async function brakeTo(vice, L, w, bits, speed, way, most = 150) {
  let frame = 0;
  while (!w.car.wayOn && frame++ < most) await pass(vice, L, w, bits, `driving to it, ${frame}`);
  assert.equal(w.car.wayOn, way, `emergency braking engaged, ${frame} frames in`);
  assert.equal(w.assist.said, 'BRAKE');
  const { what, moving } = w.assist.brakes, from = speed(w);
  assert.ok(from >= (way === 1 ? B.AHEAD : B.BACK), `going fast enough to look (${from})`);
  let braking = 0;
  const heard = [await voice3(vice)];
  for (frame = 1; w.car.wayOn && frame <= 200; frame++) {
    const was = speed(w);
    await pass(vice, L, w, bits, `braking, ${frame}`);
    if (heard.length < 16) heard.push(await voice3(vice));
    if (frame === 1) assert.equal(await hint(vice), BRAKE, 'its message');
    assert.ok(speed(w) >= 0 && speed(w) <= was, `slowing, never turned back (${was} to ${speed(w)})`);
    if (w.car.brakeBy) braking++;
  }
  assert.equal(w.car.wayOn, 0, 'braked to a stop');
  assert.ok(braking > 5, `it braked (${braking} frames)`);
  assert.deepEqual([w.car.latch, w.car.released], [way, 0], 'latched the way it went');
  return { what, moving, from, frames: frame, heard };
}

/** Hold `bits` the way it latched: it does not go, and says to lift off the gas. */
async function latched(vice, L, w, bits) {
  const at = [w.car.x, w.car.y];
  await hold(vice, L, w, bits, 30, 'the gas held after it');
  assert.equal(w.assist.said, 'LIFT');
  assert.equal(await hint(vice), LIFT, 'lift off the gas, then press again');
  assert.deepEqual([w.car.x, w.car.y], at, 'it did not go');
  assert.ok(w.car.latch, 'still latched');
}

test('the walls the look sees: unpacked in bank 1 at the start, every cell of the city as car.box finds it', () =>
  run(quiet, false, async (vice, w, L, F) => {
    // brakes.init unpacks the tiles' walls (walls_rle) and makes the cells from them: bit Qx & 7 of byte Qy of page
    // Qx / 8 set if the box with its top left corner anywhere in the 8-pixel cell Qx, Qy touches a wall or the edge.
    const across = 2 * 98, cells = await vice.read(F['brakes.cells'], Math.ceil(across / 8) * 256, 'ram01');
    let walls = 0;
    for (let qy = 0; qy < across; qy++) {
      for (let qx = 0; qx < across; qx++) {
        const got = (cells[(qx >> 3) * 256 + qy] >> (qx & 7)) & 1;
        const meant = box(8 * qx + 4, 8 * qy + 4);
        assert.equal(box(8 * qx + 11, 8 * qy + 11), meant, `the same across cell ${qx}, ${qy}`);
        assert.equal(got, +meant, `cell ${qx}, ${qy}`);
        walls += got;
      }
    }
    assert.ok(walls > 1000 && walls < across * across - 1000, `walls and streets both (${walls})`);
  }));

test('emergency braking: driven at the edge of the city, it sees it, brakes to a stop short of it with its message, and the gas held then does nothing; let go of and pressed again it goes, and brakes again; getting out ends it', () =>
  run(quiet, false, async (vice, w, L, F) => {
    await putAt(vice, L, w, 200, 200, NORTH);
    const before = await missed(vice, L);
    await fit(vice, L, F, w, 0x40, SEEN);
    const first = await brakeTo(vice, L, w, JOY.UP, ahead, 1);
    assert.deepEqual([first.what, first.moving], [0xff, 0], 'a wall');
    // Its beeps on voice 3, the radio held for them: three short pulses at 1760 Hz, in the 16 frames from then.
    const beep = [pitch(1760), 0x41, 0x22, 0x92];
    assert.equal(first.heard.length, 16, 'heard for 16 frames');
    assert.deepEqual(gates(first.heard), [beep, beep, beep], 'three beeps');
    assert.ok(first.heard.every((v) => v.f === pitch(1760)), 'nothing else on voice 3 meanwhile');
    assert.deepEqual(first.heard.map((v) => v.ctrl & 1).join(''), '0010000100010000', 'each a frame, 4 and 3 frames apart');
    assert.ok(w.car.y >> 8 > 10, `short of it (${w.car.y >> 8})`);
    await latched(vice, L, w, JOY.UP);
    // Down: the other way, so the gas is let go of; then up again goes, and it brakes again.
    await hold(vice, L, w, JOY.DOWN, 20, 'backing');
    assert.deepEqual([w.car.latch, w.car.released], [1, 1], 'let go of');
    assert.ok(w.car.vy > 0, 'backing');
    await hold(vice, L, w, 0, 40, 'rolling to a stop');
    await pass(vice, L, w, JOY.UP, 'up again');
    assert.equal(w.car.latch, 0, 'pressed again');
    assert.ok(w.car.vy < 0, 'it goes');
    const again = await brakeTo(vice, L, w, JOY.UP, ahead, 1);
    assert.equal(again.what, 0xff, 'the wall again');
    await press(vice, L, w, 'getting out');
    assert.equal(w.player.on, 1, 'out');
    assert.deepEqual(['wayOn', 'brakeBy', 'latch', 'released', 'tell'].map((k) => w.car[k]), [0, 0, 0, 0, 0], 'all over');
    assert.equal(await missed(vice, L) - before, 0, 'no frame was late');
  }));

test('emergency braking backing: reversed at the edge of the city it brakes to a stop short of it, and down held then does nothing', () =>
  run(quiet, false, async (vice, w, L, F) => {
    await putAt(vice, L, w, 200, 60, SOUTH);
    const before = await missed(vice, L);
    await fit(vice, L, F, w, 0x40, SEEN);
    const { what } = await brakeTo(vice, L, w, JOY.DOWN, astern, 0xff);
    assert.equal(what, 0xff, 'a wall');
    await latched(vice, L, w, JOY.DOWN);
    assert.equal(await missed(vice, L) - before, 0, 'no frame was late');
  }));

test('emergency braking for a person walking ahead: always seen, braked for till the car stops behind them, never run over', () =>
  run(quiet, false, async (vice, w, L, F) => {
    await putAt(vice, L, w, 200, 400, NORTH);
    const before = await missed(vice, L);
    const p = await putPerson(vice, L, w.people, 0, { x: 196, y: 200, way: 0, spd: 90, wait: 0 });
    await fit(vice, L, F, w, 0x40, UNSEEN); // (seen all the same: walking)
    const { what, moving } = await brakeTo(vice, L, w, JOY.UP, ahead, 1, 120);
    assert.deepEqual([what, moving], [1, 1], 'them, walking');
    assert.ok(p.on && !p.down, 'not run over');
    assert.ok(p.py < (w.car.y >> 8) - 10, `stopped behind them (${w.car.y >> 8}, ${p.py})`);
    await latched(vice, L, w, JOY.UP);
    assert.equal(await missed(vice, L) - before, 0, 'no frame was late');
  }));

test('emergency braking for a car: one standing in the way, seen, and one driving ahead, braked for till the car stops behind it', () =>
  run(quiet, false, async (vice, w, L, F) => {
    await putAt(vice, L, w, 200, 400, NORTH);
    let before = await missed(vice, L);
    const parked = await putTrafficCar(vice, L, w, 1, { x: 202, y: 250, dir: 3, cruise: 0, col: 3, wreck: 1 });
    await fit(vice, L, F, w, 0x40, SEEN);
    const standing = await brakeTo(vice, L, w, JOY.UP, ahead, 1);
    assert.deepEqual([standing.what, standing.moving], [0x11, 0], 'the car in place 1, standing');
    assert.ok((w.car.y >> 8) - parked.py > 20, `short of it (${w.car.y >> 8}, ${parked.py})`);
    await latched(vice, L, w, JOY.UP);
    let late = await missed(vice, L) - before;
    // The other lane, a car driving ahead at its cruising speed.
    await putAt(vice, L, w, 216, 420, NORTH);
    before = await missed(vice, L);
    const going = await putTrafficCar(vice, L, w, 2, { x: 216, y: 330, dir: 3, cruise: 40 });
    await fit(vice, L, F, w, 0x40, UNSEEN); // (seen all the same: going)
    const driving = await brakeTo(vice, L, w, JOY.UP, ahead, 1);
    assert.deepEqual([driving.what, driving.moving], [0x12, 1], 'the car in place 2, going');
    assert.ok((w.car.y >> 8) - going.py > 20, `behind it (${w.car.y >> 8}, ${going.py})`);
    late += await missed(vice, L) - before;
    assert.equal(late, 0, 'no frame was late');
  }));

test('no emergency braking for a wall it did not see, nor in a car without it: those drive into it', () =>
  run(quiet, false, async (vice, w, L, F) => {
    // (Lane assist only first: brakes.seen is still 0 from the start there, as emergency braking never looks.)
    for (const [assist, seed, what] of [[0x80, SEEN, 'lane assist only'], [0x40, UNSEEN, 'not seen']]) {
      await putAt(vice, L, w, 200, 200, NORTH);
      await fit(vice, L, F, w, assist, seed);
      let crashed = false, looked = false;
      for (let frame = 1; frame <= 110; frame++) {
        const was = w.car.vy;
        await pass(vice, L, w, JOY.UP, `${what}: driving at it, ${frame}`);
        assert.equal(w.car.wayOn, 0, `${what}: no braking`);
        if (w.assist.brakes.seen === 0xff) looked = true;
        if (was < 0 && w.car.vy > 0) crashed = true;
      }
      assert.equal(looked, assist === 0x40, `${what}: looked at it, or not`);
      assert.equal(w.assist.brakes.sees, 0, `${what}: not seen`);
      assert.ok(crashed, `${what}: into the wall`);
      assert.equal(w.assist.said, null, `${what}: nothing said`);
    }
  }));

test('driven about in traffic with emergency braking: the program and models agree, the look always in time, no frame late', () =>
  run(busy, true, async (vice, w, L, F) => {
    await fit(vice, L, F, w, 0x40, SEEN);
    let seed = 64, bits = 0, braked = 0;
    const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 16;
    const before = await missed(vice, L);
    for (let frame = 1; frame <= 1500; frame++) {
      if (frame % 12 === 1) bits = [JOY.UP, JOY.UP, JOY.UP | JOY.LEFT, JOY.UP | JOY.RIGHT, JOY.DOWN, 0, JOY.UP, JOY.UP][random() & 7];
      const was = w.car.wayOn;
      await pass(vice, L, w, bits, `after ${frame} frames`);
      if (w.car.wayOn && !was) braked++;
    }
    assert.equal(w.player.on, 0, 'still at the wheel');
    assert.ok(braked >= 2, `it braked (${braked} times)`);
    assert.equal(w.assist.brakes.aborts, 0, 'no look ran out of time');
    assert.equal(await missed(vice, L) - before, 0, 'no frame was late');
  }));

// ---------- the alarm and the hazard lights ----------

// The alarm's words, and the police car's (src/assist.asm).
const ALARM_SAID = {
  BWEEP: 'BWEEP BWEEP. NOBODY LOOKS UP.', WAILS: 'THE CAR ALARM WAILS. NOBODY CARES.', ANTHEM: "CAR ALARM: SLEAZEBURG'S CITY ANTHEM",
  'NO ONE': 'THE ALARM REPORTS YOU TO NO ONE', 1987: 'CAR ALARMS: IGNORED SINCE 1987', EXPECT: 'CAR ALARM: WHAT DID YOU EXPECT?',
};

test('the car alarm: anti-theft stopping the car sets it off on voice 3, the radio held for it, high and low notes in turn; quieter further off, and not heard from 285 pixels; its word 7 seconds in, near it; and its end at 20 seconds', () =>
  run(quiet, false, async (vice, w, L, F) => {
    const { HIGH, LOW } = SOUND;
    await putAt(vice, L, w, 200, 440, NORTH);
    await fit(vice, L, F, w, 2, SEEN);
    const before = await missed(vice, L);
    let frame = 0;
    while (w.car.assist > 1 && frame++ < 40) await pass(vice, L, w, 0, `sitting in it, ${frame}`);
    assert.equal(w.car.assist, 1, `stopped for good, ${frame} frames in`);
    assert.equal(w.assist.said, 'THEFT');
    assert.deepEqual([w.traffic.alarmCar, w.traffic.carCop], [w.traffic.n, 0], "the player's car's alarm, not a police car's");
    // In it, every note at its loudest (an attack rate of 4), the radio held: nothing else on voice 3.
    const heard = [await voice3(vice)];
    for (frame = 2; frame <= 61; frame++) {
      await pass(vice, L, w, 0, `the alarm going, frame ${frame}`);
      heard.push(await voice3(vice));
    }
    assert.ok(heard.every((v) => v.f === HIGH || v.f === LOW), 'nothing but the alarm on voice 3');
    assert.deepEqual(gates(heard), [HIGH, LOW, HIGH, LOW, HIGH].map((f) => [f, 0x41, 0x40, 0xf6]), 'high and low in turn');
    assert.deepEqual(heard.flatMap((v, i) => (v.ctrl & 1 ? [i + 1] : [])), [3, 15, 28, 40, 53], 'a note each 12 frames, then 13');
    assert.equal(await missed(vice, L) - before, 0, 'no frame was late');
    // Out of it, the alarm stays with the car; 350 frames in, the player near it, its word in the status line.
    await press(vice, L, w, 'getting out');
    assert.equal(w.player.on, 1, 'out');
    assert.equal(w.traffic.alarmCar, w.traffic.mine, 'the alarm with the car left');
    assert.equal(w.assist.sound.rate, 4, 'beside it, as loud');
    while (!(w.assist.said in ALARM_SAID) && SOUND.FRAMES - w.assist.sound.left < 400) await pass(vice, L, w, 0, 'standing by it');
    assert.ok(w.assist.said in ALARM_SAID, `its word (${w.assist.said})`);
    assert.equal(SOUND.FRAMES - w.assist.sound.left, 351, 'the frame after the 350th');
    await pass(vice, L, w, 0, 'standing by it');
    assert.equal(await hint(vice), ALARM_SAID[w.assist.said], 'its word');
    // Further off, quieter: the attack rate slower by steps of 20 pixels; from 285 pixels it is not heard, and the
    // radio has voice 3 for its notes.
    const car = w.traffic.cars[w.traffic.mine];
    for (const [d, rate] of [[100, 5], [200, 8], [270, 9], [280, 10], [295, 0]]) {
      await putOnFoot(vice, L, w, car.px, car.py - d);
      await hold(vice, L, w, 0, 2, `${d} pixels north of it`);
      assert.equal(w.assist.sound.rate, rate, `${d} pixels off`);
      for (let i = 0; w.assist.sound.beat && i < 13; i++) await pass(vice, L, w, 0, `${d} pixels off, to the next note`);
      const from = await missed(vice, L), heard = [], busy = [];
      for (let i = 1; i <= 25; i++) {
        await pass(vice, L, w, 0, `${d} pixels off, ${i}`);
        heard.push(await voice3(vice));
        busy.push(w.assist.sound.busy);
      }
      assert.equal(await missed(vice, L) - from, 0, `no frame was late, ${d} pixels off`);
      const notes = gates(heard).filter(([f]) => f === HIGH || f === LOW);
      if (rate) {
        const its = [rate << 4, 0xf0 | Math.max(rate, 6)];
        assert.deepEqual(notes.map(([, , ad, sr]) => [ad, sr]), [its, its], `two notes at an attack rate of ${rate}, ${d} pixels off`);
        assert.ok(heard.every((v) => v.f === HIGH || v.f === LOW) && busy.every((b) => b), `the radio held, ${d} pixels off`);
      } else {
        assert.deepEqual(notes, [], `no alarm note, ${d} pixels off`);
        assert.ok(busy.every((b) => !b), `the radio's voice 3, ${d} pixels off`);
      }
    }
    // Back in it, as loud as at first; at 20 seconds it ends, and the radio has voice 3 back.
    await putOnFoot(vice, L, w, car.px, car.py - 12);
    await hold(vice, L, w, 0, 2, 'beside it again');
    await press(vice, L, w, 'getting back in');
    assert.equal(w.player.on, 0, 'in');
    assert.deepEqual([w.traffic.alarmCar, w.assist.sound.rate], [w.traffic.n, 4], "the player's car's alarm again, at its loudest");
    for (frame = 0; w.assist.sound.left && frame < SOUND.FRAMES; frame++) await pass(vice, L, w, 0, `to its end, ${frame}`);
    assert.equal(w.assist.sound.left, 0, 'its 20 seconds over');
    await pass(vice, L, w, 0, 'after it');
    assert.deepEqual([w.traffic.alarmCar, w.assist.sound.busy], [0xff, 0], 'no alarm, the radio has voice 3');
  }));

test("a stolen police car's alarm has its own word; a car alarm ends when its car floods", () =>
  run(quiet, false, async (vice, w, L) => {
    await press(vice, L, w, 'getting out');
    await hold(vice, L, w, JOY.LEFT, 60, 'west, away from their own car');
    const { px, py } = w.player;
    // A police car left standing, facing west, two steps from stopping.
    const cop = await putTrafficCar(vice, L, w, 1, { x: px - 9, y: py - 8, dir: 2, cruise: 0, col: 1, wreck: 1 });
    cop.patrol = 1;
    await vice.write(L['police.patrol'] + 1, [1]);
    await vice.write(L['radio.assist'] + 1, [2]);
    w.traffic.assist[1] = 2;
    await press(vice, L, w, 'getting in');
    assert.equal(w.player.on, 0, 'in');
    assert.equal(w.traffic.carCop, 1, 'a police car');
    let frame = 0;
    while (w.car.assist > 1 && frame++ < 40) await pass(vice, L, w, 0, `sitting in it, ${frame}`);
    assert.equal(w.assist.said, 'THEFT');
    assert.equal(w.traffic.alarmCar, w.traffic.n, "the player's car's alarm");
    for (frame = 1; w.assist.said === 'THEFT' && frame <= 400; frame++) await pass(vice, L, w, 0, `the alarm going, ${frame}`);
    assert.equal(w.assist.said, 'EXPECT', "the police car's word");
    await pass(vice, L, w, 0, 'the alarm going');
    assert.equal(await hint(vice), ALARM_SAID.EXPECT, 'its word');
    await press(vice, L, w, 'getting out');
    assert.equal(w.player.on, 1, 'out');
    const i = w.traffic.mine;
    assert.equal(w.traffic.alarmCar, i, 'the alarm with the car left');
    assert.ok(w.assist.sound.busy, 'sounding');
    // Flooded, as src/water.asm marks a car the water takes: its alarm ends, and the radio has voice 3 back.
    await vice.write(L['traffic.sink'] + i, [1]);
    w.traffic.cars[i].sink = 1;
    await pass(vice, L, w, 0, 'flooded');
    assert.deepEqual([w.traffic.alarmCar, w.assist.sound.left, w.assist.sound.busy], [0xff, 0, 0], 'the alarm over');
  }));

test('a car alarm ends when its car blows up', () =>
  run(quiet, false, async (vice, w, L) => {
    await press(vice, L, w, 'getting out');
    await hold(vice, L, w, JOY.LEFT, 60, 'west, away from their own car');
    await putLeftCar(vice, L, w, 1, { x: w.player.px - 9, y: w.player.py - 8, dir: 2 }, 2);
    await press(vice, L, w, 'getting in');
    for (let i = 1; w.car.assist > 1 && i <= 40; i++) await pass(vice, L, w, 0, `sitting in it, ${i}`);
    await press(vice, L, w, 'getting out');
    const i = w.traffic.mine;
    assert.deepEqual([w.player.on, w.traffic.alarmCar], [1, i], 'the alarm with the car left');
    await vice.write(L['traffic.hp'] + i, [DAMAGE.WHOLE + 1]);
    await vice.write(L['damage.any'], [255]);
    w.traffic.cars[i].hp = DAMAGE.WHOLE + 1;
    await hold(vice, L, w, 0, 3, 'blown up');
    assert.deepEqual([w.traffic.cars[i].hp, w.traffic.alarmCar, w.assist.sound.busy], [0, 0xff, 0], 'the alarm over');
  }));

test("an alarmed car's hazard lights: yellow at its four corners with each high note, drawn for the way it faces; the player's car's on sprite 0 over it, the car listed with the traffic then, and a car left's listed after it", () =>
  run(quiet, false, async (vice, w, L, F) => {
    assert.deepEqual([L.HAZARD_FRAME, L.HAZARD_SPRITE, L.HAZARD_LIT], [HAZARD.FRAME, HAZARD.SPRITE, HAZARD.FRAME + 63], 'its frame: in bank 0, its last byte the switch');
    assert.ok(!hazardBitmap(0).equals(hazardBitmap(1)) && hazardBitmap(0).some((b) => b), 'a frame for each way');
    await putAt(vice, L, w, 200, 440, NORTH);
    await fit(vice, L, F, w, 2, SEEN);
    const before = await missed(vice, L);
    let frame = 0;
    while (w.car.assist > 1 && frame++ < 40) await pass(vice, L, w, 0, `sitting in it, ${frame}`);
    assert.equal(w.traffic.alarmCar, w.traffic.n, "the player's car's alarm");
    // In it: on a high note, sprite 0 shows the lights in yellow, drawn for the way it faces, and the car is listed
    // for sprites 1-7; on a low note, sprite 0 is the car as ever. The program's sprite 0 and its whole picture
    // each frame of two notes each way (12 frames high, 13 low): 24 frames of 50 lit.
    const mine = CAR_SPRITE + direction16(NORTH);
    let lit = 0;
    for (frame = 1; frame <= 50; frame++) {
      const what = `in it, frame ${frame} of the alarm`, was = w.assist.sound.frameLit;
      await pass(vice, L, w, 0, what);
      const on = w.zeroHazard, cars = w.list.filter((s) => s.pointer === mine);
      lit += on;
      assert.equal(on, was, `lit as bank 1 left it after the pass before, ${what}`);
      const [sp] = await vice.read(L['frame.next_sp'], 1), [sc] = await vice.read(L['frame.next_sc'], 1);
      assert.deepEqual([sp, sc], on ? [HAZARD.SPRITE, HAZARD.YELLOW] : [mine, w.zero().colour], `sprite 0, ${what}`);
      assert.equal(cars.length, on, `the car listed if lit, ${what}`);
      if (on) assert.deepEqual([cars[0].x, cars[0].y, cars[0].colour], [w.zero().x, w.zero().y, w.zero().colour], `where sprite 0 would show it, ${what}`);
      if (on) assert.ok((await vice.read(HAZARD.FRAME, 63)).equals(hazardBitmap(direction16(NORTH))), `drawn facing north, ${what}`);
      await assertPicture(vice, L, w, what);
    }
    assert.equal(lit, 24, 'lit on the high notes');
    assert.equal(await missed(vice, L) - before, 0, 'no frame was late in it');
    // Out of it, and a few steps off: the lights stay with the car, listed after it. Turned (as no car left turns:
    // to see them drawn afresh), drawn for its new way at the next high note.
    await press(vice, L, w, 'getting out');
    const i = w.traffic.mine, car = w.traffic.cars[i];
    assert.equal(w.traffic.alarmCar, i, 'the alarm with the car left');
    await putOnFoot(vice, L, w, car.px, car.py - 30);
    car.face = 9;
    await vice.write(L['traffic.face'] + i, [car.face]);
    await hold(vice, L, w, 0, 2, 'put on foot by it'); // (a new screen)
    const out = await missed(vice, L);
    lit = 0;
    for (frame = 1; frame <= 50; frame++) {
      const what = `left, frame ${frame}`, on = w.assist.sound.frameLit; // (as bank 1 left it after the pass before)
      await pass(vice, L, w, 0, what);
      const at = w.list.findIndex((s) => s.pointer === CAR_SPRITE + car.face), lights = w.list.filter((s) => s.pointer === HAZARD.SPRITE);
      lit += on;
      assert.ok(at >= 0, `the car listed, ${what}`);
      assert.equal(lights.length, on, `its lights listed if lit, ${what}`);
      if (on) assert.deepEqual(w.list[at + 1], { y: w.list[at].y, x: w.list[at].x, pointer: HAZARD.SPRITE, colour: HAZARD.YELLOW | 0x40 }, `after it, over it, ${what}`);
      if (on && w.assist.sound.drawn === 1) assert.ok((await vice.read(HAZARD.FRAME, 63)).equals(hazardBitmap(9)), `drawn for its new way, ${what}`);
      await assertPicture(vice, L, w, what);
    }
    assert.equal(lit, 24, 'lit on the high notes');
    assert.equal(w.assist.sound.drawn, 1, 'drawn afresh');
    assert.equal(await missed(vice, L) - out, 0, 'no frame was late by it');
    // Its alarm over (its car no longer the one stopped: as if another took the place): no lights.
    while (!w.assist.sound.frameLit) await pass(vice, L, w, 0, 'to a high note');
    await vice.write(L['radio.assist'] + i, [0]);
    w.traffic.assist[i] = 0;
    await pass(vice, L, w, 0, 'over');
    assert.deepEqual([w.traffic.alarmCar, w.assist.sound.left], [0xff, 0], 'the alarm over');
    assert.equal((await vice.read(HAZARD.FRAME + 63, 1))[0], 0, 'not lit');
    await pass(vice, L, w, 0, 'after it');
    assert.equal(w.list.filter((s) => s.pointer === HAZARD.SPRITE).length, 0, 'no lights listed');
    await assertPicture(vice, L, w, 'after it');
  }));
