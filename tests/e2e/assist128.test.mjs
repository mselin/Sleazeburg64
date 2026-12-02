// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of Sleazeburg128's driver assistance on modern (the design's "Cursed driver assistance";
// src/assist.asm in bank 1, src/dial.asm in bank 0), set to modern on the title page as a player sets it.
// Anti-theft: every police car has it, and one car in five else; 10 to 25 seconds after the player takes one it
// stops the car for good, with its message, and getting back in, the immobiliser says no. Lane assist: one car in
// five that is not a police car; driven forward fast enough, every 5 to 15 seconds it takes the wheel for 40
// frames, with its message. The real program in x128, the models held to it frame by frame (play.mjs; assist-
// model.mjs, with car-model.mjs, traffic-model.mjs and foot-model.mjs). On classic there is none: c128.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOY, ROOT } from './vice.mjs';
import { assemble, readPanel, withProgram } from './game.mjs';
import { World, missed, pass, putCar, putTrafficCar } from './play.mjs';
import { P, setRiders } from './people-model.mjs';
import { C } from './car-model.mjs';
import { readPng, title128 } from '../../tools/picture.mjs';

const THEFT = 'ANTI-THEFT ENGAGED: ENGINE IMMOBILISED', NO = 'THE IMMOBILISER SAYS NO', LANE = 'CURSED LANE ASSIST TOOK OVER';
const HINT_CAR = 'FIRE: HANDBRAKE. STANDING STILL: GET OUT';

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
const quiet = build('assist128', { SPAWN: 0 });
const busy = build('assist128-traffic', {});
const CIA1_PORT_B = 0xdc01, CIA1_DDR_B = 0xdc03, D_ROW = 0x04; // D: the keyboard's column 2 (port A), row 2 (port B)
const RIDER_COL = 0xff; // people.RIDER_COL: modern's riders' colour (a constant: not in the labels)
const hint = async (vice) => (await readPanel(vice))[2];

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
async function press(vice, L, w, what) {
  await pass(vice, L, w, 0, `before ${what}`);
  await pass(vice, L, w, JOY.FIRE, what);
}
/** A car with no driver in place `i`, as the player leaves one, with driver assistance `assist`. */
async function putLeftCar(vice, L, w, i, at, assist) {
  await putTrafficCar(vice, L, w, i, { ...at, cruise: 0, col: 3, wreck: 1 });
  await vice.write(L['radio.assist'] + i, [assist]);
  w.traffic.assist[i] = assist;
}
/** The forward speed of the player's car, along the way it faces west. */
const westward = (w) => -w.car.vx;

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
    await pass(vice, L, w, JOY.UP | JOY.RIGHT, 'right held');
    assert.equal(await hint(vice), LANE, 'its message');
    const angle = w.car.angle;
    for (frame = 1; w.assist.swerve; frame++) {
      await pass(vice, L, w, JOY.UP | (frame & 16 ? JOY.LEFT : JOY.RIGHT), `the stick fighting it, ${frame}`);
    }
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

test('the traffic on modern: every police car has anti-theft, and about one car in five else, 17 to 39 steps; lane assist in about one car in five, never a police car', () =>
  run(busy, true, async (vice, w, L) => {
    const seen = new Map(); // each car that came, by the frame it came, with its driver assistance
    let seed = 1987, bits = 0;
    const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 16;
    // Late frames counted pass by pass: none at the wheel or on foot. A pass that gets out of the car straight
    // after the screen swapped can be late on classic too, and on main (#205): that pass alone is left out.
    const late = [], gotOut = [];
    for (let frame = 1; frame <= 3000; frame++) {
      if (frame % 12 === 1) bits = [JOY.UP, JOY.UP, JOY.UP | JOY.LEFT, JOY.UP | JOY.RIGHT, JOY.DOWN, 0, JOY.UP, JOY.UP | JOY.FIRE][random() & 7];
      const was = w.traffic.cars.map((c) => c.on && c), wasOn = w.player.on, before = await missed(vice, L);
      await pass(vice, L, w, bits, `after ${frame} frames`);
      w.traffic.cars.forEach((c, i) => c.on && c !== was[i] && !c.wreck && seen.set(`${frame}:${i}`, { police: c.patrol || c.cop, assist: w.traffic.assist[i] }));
      if (await missed(vice, L) !== before) (!wasOn && w.player.on ? gotOut : late).push(frame);
    }
    if (gotOut.length) console.log(`late getting out (#205): frames ${gotOut.join(', ')}`);
    const cars = [...seen.values()];
    const armed = cars.filter((c) => c.assist & 0x7f), police = cars.filter((c) => c.police), others = cars.filter((c) => !c.police);
    assert.ok(cars.length >= 20, `enough cars came (${cars.length})`);
    for (const c of armed) assert.ok((c.assist & 0x7f) >= 17 && (c.assist & 0x7f) <= 39, `10-25 seconds (${c.assist & 0x7f} steps)`);
    for (const c of police) assert.ok(c.assist & 0x7f, 'every police car has it');
    for (const c of police) assert.ok(!(c.assist & 0x80), 'no police car has lane assist');
    const share = others.filter((c) => c.assist & 0x7f).length / others.length;
    assert.ok(share > 0 && share < 0.5, `some other cars have it, not most (${armed.length} of ${cars.length}, ${police.length} police)`);
    const lane = others.filter((c) => c.assist & 0x80).length / others.length;
    assert.ok(lane > 0 && lane < 0.5, `some other cars have lane assist, not most (${lane.toFixed(2)})`);
    assert.deepEqual(late, [], 'no frame was late, but for getting out (#205)');
  }));
