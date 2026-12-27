// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of what cars take (src/damage.asm): walls, crashes, rams and shots, the smoke, the fire, the
// explosion and what it does to what is near, the wreck, and the paint shop's repair.
//
// The real program runs in VICE, held frame by frame to the models (damage-model.mjs for the sums, World.blowUp in
// play.mjs for the explosion). The numbers here are the design's (specs/design.md in mselin/gta-c64), in hundredths of
// what the kind of car can take. Nothing drives or walks by itself, so that each test has only what it puts there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOY } from './vice.mjs';
import { CAR_SPRITE, PANEL_SCREEN, ROWS, assemble, readPanel, screenText, withProgram } from './game.mjs';
import { PAINT, World, assertPicture, missed, pass, putCar, putHealth, putOnFoot, putTrafficCar } from './play.mjs';
import { DAMAGE } from './damage-model.mjs';
import { G, P, putPerson } from './people-model.mjs';
import { putHeat } from './heat-model.mjs';
import { K } from './pickups-model.mjs';

// ---------- the set-up ----------

const game = assemble('damage', { defs: { SPAWN: 0, HONK: 0 } });
const L = game.labels;

const run = (body) =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(L.ready);
    const w = new World({ honk: false, traffic: { spawn: false } });
    await pass(vice, L, w, 0, 'first');
    await body(vice, w);
  });

async function hold(vice, w, bits, frames, what) {
  for (let i = 1; i <= frames; i++) await pass(vice, L, w, bits, `${what}, frame ${i}`);
}
/** Pass by pass until `done()`, `most` frames at most; the frames it took. */
async function until(vice, w, bits, done, most, what) {
  let i = 0;
  while (!done() && i < most) await pass(vice, L, w, bits, `${what}, frame ${++i}`);
  assert.ok(done(), `${what}: within ${most} frames`);
  return i;
}

const NORTH = 0xc000;
/** The top street, which runs the whole way across: a car at rest there, facing east, and one ahead of it. */
const STREET = { x: 200, y: 24 };
/** On the pavement down the west side of the first block, with room to the north (gun.test.mjs). */
const PAVEMENT = { x: 40, y: 150 };

const message = async (vice) => screenText(await vice.read(L.msg_buf, 64));
const heat = (w) => w.heat.points;

/** The player's car put on the top street. */
async function onStreet(vice, w) {
  await putCar(vice, L, w, STREET.x, STREET.y);
  await hold(vice, w, 0, 3, 'put on the street');
}
/** The player put on foot on the pavement. */
async function onPavement(vice, w) {
  await putOnFoot(vice, L, w, PAVEMENT.x, PAVEMENT.y, 6);
  await hold(vice, w, 0, 3, 'put on the pavement');
}
/** A car standing with no driver. */
const parked = (vice, w, i, x, y, more = {}) =>
  putTrafficCar(vice, L, w, i, { x, y, dir: 0, cruise: 0, wreck: 1, ...more });
/** Car i a chasing police car, in the program and the model. */
async function chasing(vice, w, i) {
  w.traffic.cars[i].cop = 1;
  await vice.write(L['police.cop'] + i, [1]);
}
/** The colours car c is listed in, over 16 frames: a round of the smoke's, or of the flames'. */
async function colours(vice, w, c, what) {
  const seen = [];
  for (let i = 1; i <= 16; i++) {
    await pass(vice, L, w, 0, `${what}, frame ${i}`);
    const s = w.list.find((x) => x.pointer === CAR_SPRITE + c.face && x.x === c.px - w.cam.x + 19);
    seen.push(s.colour & 15);
  }
  return seen;
}
/** The panel's CAR bar: its three characters, 255 a full one. */
async function carBar(vice) {
  return [...(await vice.read(PANEL_SCREEN + ROWS * 40 + 30, 3))];
}
/** The whole picture held to the models', and a pass after it, as it leaves the program partway into the next. */
async function picture(vice, w, what) {
  await assertPicture(vice, L, w, what);
  await pass(vice, L, w, 0, `after the picture of ${what}`);
}
const count = (list, v) => list.filter((x) => x === v).length;

// ---------- being hurt ----------

test('into a wall at speed the car loses health, and the panel\'s bar with it; at a crawl it does not', () =>
  run(async (vice, w) => {
    await putCar(vice, L, w, 200, 200, NORTH); // (a building to the north: assist128.test.mjs)
    await hold(vice, w, 0, 3, 'put below a building');
    assert.deepEqual(await carBar(vice), [255, 255, 255], 'a full bar');
    await until(vice, w, JOY.UP, () => w.car.hp < DAMAGE.WHOLE, 110, 'driving at the wall');
    assert.ok(w.car.hp >= 70 && w.car.hp <= 95, `a dent (${w.car.hp})`);
    await hold(vice, w, 0, 3, 'the panel');
    const shown = await carBar(vice);
    assert.deepEqual(shown.slice(0, 2), [255, 255], 'less of the bar');
    assert.notEqual(shown[2], 255, 'less of the bar');
    // Up against it, a nudge at a time: too slow to matter.
    const { hp } = w.car;
    await hold(vice, w, 0, 60, 'rolling to a stop');
    const rest = w.car.hp;
    for (let k = 0; k < 4; k++) {
      await hold(vice, w, JOY.UP, 4, 'a nudge');
      await hold(vice, w, 0, 6, 'and off');
    }
    assert.ok(rest <= hp);
    assert.equal(w.car.hp, rest, 'nothing for a nudge');
  }));

test('a crash hurts both cars, the lighter more: an ordinary car, a police car, and the limo least', () =>
  run(async (vice, w) => {
    const lost = {};
    for (const kind of ['car', 'police']) {
      await onStreet(vice, w);
      await putHealth(vice, L, w, 100);
      const c = await parked(vice, w, 0, STREET.x + 110, STREET.y);
      if (kind === 'police') await chasing(vice, w, 0);
      await until(vice, w, JOY.UP, () => w.car.hp < 100, 120, `into a ${kind}`);
      assert.ok(c.hp < 100, 'both');
      assert.ok(100 - w.car.hp > 100 - c.hp, "the player's sports car takes more of its own");
      lost[kind] = (100 - c.hp) / (100 - w.car.hp);
      await hold(vice, w, 0, 30, 'after it');
    }
    assert.ok(lost.car > lost.police, 'the police car is the sturdier');
  }));

test('from heat 3, a police car that rams the player hurts both', () =>
  run(async (vice, w) => {
    await onStreet(vice, w);
    await putHeat(vice, L, w.heat, { level: 3, points: 2 * 60, cool: 60000 });
    const c = await putTrafficCar(vice, L, w, 0, { x: STREET.x - 60, y: STREET.y, dir: 0, cruise: 250, col: 1 });
    await chasing(vice, w, 0);
    await until(vice, w, 0, () => w.car.hp < 100, 120, 'rammed');
    assert.ok(c.hp < 100, 'the police car too');
    assert.ok(w.car.vx > 0, 'knocked along');
  }));

test('shots: 20 hundredths of an ordinary car, 14 of a police car, till it burns', () =>
  run(async (vice, w) => {
    await onPavement(vice, w);
    await vice.write(L['status.ammo'], [0x20]);
    w.pickups.ammo = 20;
    const shoot = async (what) => {
      await until(vice, w, 0, () => w.people.bullets.every((b) => !b.ticks) && !w.player.arm, 60, 'ready');
      await hold(vice, w, 0, G.WAIT, 'ready');
      await pass(vice, L, w, JOY.FIRE, what);
      await until(vice, w, 0, () => w.people.bullets.every((b) => !b.ticks), 30, what);
    };
    const c = await parked(vice, w, 1, 40, 95, { dir: 3 });
    for (const left of [80, 60, 40, 20]) {
      await shoot('at a car');
      assert.equal(c.hp, left);
    }
    await shoot('the last');
    assert.ok(c.hp > DAMAGE.WHOLE, 'on fire');
    const cop = await parked(vice, w, 1, 40, 95, { dir: 3 });
    await chasing(vice, w, 1);
    await shoot('at a police car');
    assert.equal(cop.hp, 86);
  }));

test("an officer's shot at the player's car: the car takes it, 9 hundredths, and not the player", () =>
  run(async (vice, w) => {
    await onStreet(vice, w);
    const x = ((STREET.x - 30) << 8) | 0x80, y = (STREET.y << 8) | 0x80, vx = 0x500;
    w.people.bullets[0] = { ticks: 20, x, y, vx, vy: 0, own: 1 };
    for (const [name, value] of Object.entries({ xf: x, xl: x >> 8, xh: x >> 16, yf: y, yl: y >> 8, yh: y >> 16,
      vxl: vx, vxh: vx >> 8, vyl: 0, vyh: 0, own: 1, ticks: 20 }))
      await vice.write(L[`gun.${name}`], [value & 255]);
    const { hp } = w;
    await until(vice, w, 0, () => w.car.hp < 100, 20, "an officer's bullet");
    assert.equal(w.car.hp, 91);
    assert.equal(w.hp, hp, 'the car takes it, not the player');
  }));

// ---------- being seen, and slow ----------

test('a hurt car smokes, grey and then black; burning, it flashes yellow, orange and red, and white at the end', () =>
  run(async (vice, w) => {
    await onPavement(vice, w);
    for (const [hp, dark, what] of [[46, null, 'not yet'], [44, 12, 'grey smoke'], [19, 0, 'black smoke']]) {
      const c = await parked(vice, w, 0, 100, 150, { hp, col: 5 });
      const seen = await colours(vice, w, c, what);
      assert.equal(count(seen, 5), dark === null ? 16 : 12, `${what}: its own colour`);
      if (dark !== null) assert.equal(count(seen, dark), 4, what);
      await picture(vice, w, what);
    }
    const c = await parked(vice, w, 0, 100, 150, { hp: DAMAGE.WHOLE + DAMAGE.BURNS, col: 5 });
    const seen = await colours(vice, w, c, 'burning');
    assert.deepEqual([7, 8, 2].map((v) => count(seen, v)), [4, 8, 4], 'yellow, orange, red, orange');
    await picture(vice, w, 'burning');
    await until(vice, w, 0, () => c.hp <= DAMAGE.WHOLE + DAMAGE.WHITE_HOT, 130, 'to the end');
    await pass(vice, L, w, 0, 'the end');
    assert.ok(w.list.some((s) => s.pointer === CAR_SPRITE + c.face && (s.colour & 15) === 1), 'white');
  }));

test('a car on its last legs is slow: 0.7 of its top speed', () =>
  run(async (vice, w) => {
    const top = async (hp) => {
      await onStreet(vice, w);
      await putHealth(vice, L, w, hp);
      let most = 0;
      for (let i = 1; i <= 110; i++) {
        await pass(vice, L, w, JOY.UP, `at ${hp}, frame ${i}`);
        most = Math.max(most, w.car.vx);
      }
      return most;
    };
    const well = await top(40), badly = await top(39);
    assert.equal(badly, Math.round(0.7 * well));
  }));

// ---------- blowing up ----------

test('a car on fire blows up after 2.6 seconds: people near die, which is no crime, cars near are hurt and catch fire in turn, the player on foot loses 60; what is left is black, and nobody gets into it', () =>
  run(async (vice, w) => {
    await onPavement(vice, w);
    const { x, y } = PAVEMENT;
    const c = await parked(vice, w, 0, x, y - 26, { hp: 5 });
    const weak = await parked(vice, w, 1, x, y - 51, { hp: 50 });
    const far = await parked(vice, w, 2, x, y - 100);
    const near = await putPerson(vice, L, w.people, 3, { x: x + 6, y: y - 30, spd: 0, wait: 255 });
    const away = await putPerson(vice, L, w.people, 2, { x, y: y + 60, spd: 0, wait: 255 });
    const late = await missed(vice, L), points = heat(w), { hp } = w;
    c.hp = DAMAGE.WHOLE + DAMAGE.BURNS;
    await vice.write(L['traffic.hp'], [c.hp]);
    await vice.write(L['damage.any'], [255]);
    const frames = await until(vice, w, 0, () => c.hp === 0, 140, 'burning');
    assert.ok(frames >= DAMAGE.BURNS - 1 && frames <= DAMAGE.BURNS + 1, `2.6 seconds (${frames} frames)`);
    assert.ok(near.down > 0 && !near.ko, 'dead');
    assert.equal(away.down, 0, 'far enough');
    assert.equal(heat(w), points, 'no crime');
    assert.equal(w.hp, hp - DAMAGE.BLAST_HURTS, 'the player hurt');
    assert.ok(weak.hp > DAMAGE.WHOLE, 'the one near is on fire in turn');
    assert.equal(far.hp, 100);
    await pass(vice, L, w, 0, 'the wreck');
    assert.equal(await missed(vice, L) - late, 0, 'no frame was late');
    assert.ok(w.list.some((s) => s.pointer === CAR_SPRITE + c.face && (s.colour & 15) === 0), 'black');
    await picture(vice, w, 'burnt out, and one burning');
    // Out of the way of the next, and back: nobody gets into it.
    await putOnFoot(vice, L, w, x, y + 60, 6);
    await until(vice, w, 0, () => weak.hp === 0, 140, 'the next');
    await putOnFoot(vice, L, w, x, y - 26 + 14, 6);
    await hold(vice, w, 0, 3, 'beside the wreck');
    await pass(vice, L, w, JOY.FIRE, 'fire');
    assert.equal(w.player.on, 1, 'not into that');
    await hold(vice, w, 0, 3, 'let go');
  }));

test('a bullet flies over a burnt-out car', () =>
  run(async (vice, w) => {
    await onPavement(vice, w);
    await vice.write(L['status.ammo'], [0x03]);
    w.pickups.ammo = 3;
    await parked(vice, w, 1, 40, 110, { dir: 3, hp: 0 });
    const c = await parked(vice, w, 2, 40, 70, { dir: 3 });
    await pass(vice, L, w, 0, 'a wreck between');
    await pass(vice, L, w, JOY.FIRE, 'the shot');
    await until(vice, w, 0, () => w.people.bullets.every((b) => !b.ticks), 30, 'flying');
    assert.equal(c.hp, 80, 'the car behind it is hit');
  }));

test('at the wheel of a car on fire the panel says so; got out of in time, the player lives; if not, they are wasted', () =>
  run(async (vice, w) => {
    // A last knock sets it alight.
    await onStreet(vice, w);
    await putHealth(vice, L, w, 1);
    await parked(vice, w, 0, STREET.x + 110, STREET.y);
    await until(vice, w, JOY.UP, () => w.car.hp > DAMAGE.WHOLE, 200, 'a last knock');
    await hold(vice, w, 0, 2, 'on fire');
    assert.match(await message(vice), /FIRE/);
    await picture(vice, w, 'the car burning');
    // Left burning, it burns on with nobody in it.
    await onStreet(vice, w);
    await pass(vice, L, w, JOY.FIRE, 'out');
    await pass(vice, L, w, 0, 'let go');
    assert.equal(w.player.on, 1, 'out');
    const left = w.traffic.cars[w.traffic.mine];
    assert.ok(left.hp > DAMAGE.WHOLE, 'still burning');
    await putOnFoot(vice, L, w, STREET.x + 90, STREET.y, 0);
    await until(vice, w, 0, () => left.hp === 0, 140, 'watched from afar');
    assert.equal(w.paused, 0, 'alive');
    assert.equal(w.hp, 100, 'and unhurt');
  }));

test('at the wheel when it blows up: wasted, and at the hospital after it, their burnt-out car left behind', () =>
  run(async (vice, w) => {
    await onStreet(vice, w);
    w.money = 9000;
    await vice.write(L['status.money'], [0, 0x90, 0]);
    await putHealth(vice, L, w, DAMAGE.WHOLE + 5);
    await until(vice, w, 0, () => w.paused, 10, 'the last frames');
    assert.equal(w.downKind, 'wasted');
    assert.ok(w.traffic.cars.some((c) => c.on && c.hp === 0 && c.wreck === 1), 'the wreck');
    await until(vice, w, 0, () => !w.paused, 400, 'wasted');
    assert.equal(w.player.on, 1, 'on foot');
    assert.equal(w.hp, 100, 'healed');
  }));

test('the job\'s limo blown up: the job is botched, and the limo is art', () =>
  run(async (vice, w) => {
    await vice.write(K.JOB_VARS + 64, [2]);
    w.pickups.job.next = 2;
    const j = w.pickups.items[K.J_FIRST];
    await putOnFoot(vice, L, w, j.col * 16 + 8, j.row * 16 + 8, 6);
    await until(vice, w, 0, () => w.pickups.job.on, 6, 'at a J');
    await onPavement(vice, w); // (off the J, or it starts the job again)
    const slot = w.pickups.job.limo;
    w.traffic.cars[slot].hp = DAMAGE.WHOLE + 3;
    await vice.write(L['traffic.hp'] + slot, [DAMAGE.WHOLE + 3]);
    await vice.write(L['damage.any'], [255]);
    await until(vice, w, 0, () => !w.pickups.job.on, 60, 'the limo burning');
    assert.match(await message(vice), /^JOB BOTCHED\. THE LIMO IS NOW ABSTRACT ART\./);
    assert.equal(w.pickups.job.next, 2, 'the same job next');
    await hold(vice, w, 0, 2, 'botched');
  }));

// ---------- repairs ----------

test('the paint shop repairs a car, with no heat too: $200, and as good as new; one with a scratch it leaves alone', () =>
  run(async (vice, w) => {
    const [x, y] = PAINT.AT;
    w.money = 500;
    await vice.write(L['status.money'], [0, 5, 0]);
    await putCar(vice, L, w, x, y);
    await putHealth(vice, L, w, 95);
    await hold(vice, w, 0, 10, 'with a scratch');
    assert.deepEqual([w.money, w.car.hp], [500, 95], 'nothing for a scratch');
    await putHealth(vice, L, w, 60);
    await until(vice, w, 0, () => w.car.hp === 100, 10, 'with a dent');
    assert.equal(w.money, 300, '$200');
    await hold(vice, w, 0, 3, 'the line');
    assert.ok((await readPanel(vice)).some((r) => r.startsWith('PAINT & PRAY: NEW COLOUR')));
    // Put out, even on fire.
    await vice.write(L['police.paint_wait'], [0]);
    w.paintWait = 0;
    await putHealth(vice, L, w, DAMAGE.WHOLE + 100);
    await until(vice, w, 0, () => w.car.hp === 100, 10, 'on fire');
    assert.equal(w.money, 100, '$200 more');
  }));
