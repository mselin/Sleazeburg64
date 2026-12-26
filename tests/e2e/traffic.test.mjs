// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the traffic (src/traffic.asm) and of the sprites it is shown with (src/sprites.asm).
//
// The real program runs in VICE with its cars held frame by frame to the model in traffic-model.mjs, the player's
// car and the window to the models the car tests use, Big Honk to his in honk-model.mjs, and the picture, every
// sprite included, is compared pixel by pixel. This file steps the models itself (step, pass) and not with play.mjs's
// World; the player stays at the wheel throughout.
//
// First come two long drives through the traffic as the game has it, for the rules that hold everywhere and for the
// time a frame takes. Then cars are put one by one where a test wants them: behind the player, behind and in front
// of passers-by, and in the player's way. The last part is the multiplexer: sixteen cars standing still, so that
// sprites 1 to 7 have to be shared (sprite 0 is the player's car).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOY } from './vice.mjs';
import { C, Car, direction16 } from './car-model.mjs';
import { ARROW_SPRITE, CAR_SPRITE, CENTRE_X, CENTRE_Y, Camera, MAP_SIZE, assemble, assets, camera, pictureMismatches, planned, withProgram } from './game.mjs';
import { LOWEST, PUSH, T, Traffic, TrafficCar, plan } from './traffic-model.mjs';
import { Honk, readHonk } from './honk-model.mjs';
import { modelTraffic, readTraffic } from './play.mjs';
import { Heat } from './heat-model.mjs';
import { Player } from './foot-model.mjs';
import { waterStep } from './water-model.mjs';
import { P as PEOPLE, People, ROADWAY, putPerson, readPeople } from './people-model.mjs';
import { K, Pickups, readPickups } from './pickups-model.mjs';

// ---------- the models, stepped together ----------

const START = [9 * 16, 8 * 16];
const RED = 2;
const LANE = { 0: 24, 1: 8, 2: 8, 3: 24 }; // each direction's lane, from the road's edge

/** Every sprite the model says is on screen, the one in front first: the player's car, then sprites 1-7. */
function spritesFor(car, cam, list) {
  const bitmap = (frame) => assets.car.subarray(frame * 64, frame * 64 + 63);
  const player = { x: car.px - cam.x + 31 - 12, y: car.py - cam.y + 55 - 10 - 1, colour: RED, bitmap: bitmap(direction16(car.angle)) };
  const shown = plan(list).sort((a, b) => a.hw - b.hw);
  return [player, ...shown.map(planned)];
}

/** The models of everything that moves, starting as the program does. */
function models(traffic) {
  const car = new Car(START[0] + CENTRE_X, START[1] + CENTRE_Y);
  // Passers-by come by themselves only in a build whose traffic does (SPAWN).
  const people = new People({ arrive: traffic.spawn });
  traffic.people = people; // (which traffic stops for)
  const cam = new Camera(...START);
  const pickups = new Pickups(cam);
  people.onKill = (p) => p.rider || pickups.drop(p.px, p.py); // (what someone killed drops: a rider, nothing)
  const heat = people.heat = pickups.heat = traffic.heat = new Heat(); // (which the police come by)
  return { car, player: new Player(car), cam, traffic, honk: new Honk(), people, pickups, heat, list: [] };
}

/** One pass of the main loop in the models, with the joystick held as given. */
function step(m, bits) {
  const busy = m.cam.busy; // this pass works out colour memory if the last one swapped the screens
  const cell = [...m.cam.cell]; // the character the window is in before it moves
  m.car.step(bits, m.traffic, busy);
  m.cam.follow(m.car.px, m.car.py);
  m.traffic.step(m.car.px, m.car.py, m.cam, busy);
  m.traffic.watch();
  waterStep(m, cell);
  m.honk.step(m.car, m.traffic, m.cam, cell);
  m.heat.tick(m.traffic.around);
  const moves = ((m.cam.x >> 3) ^ cell[0]) & 31 || ((m.cam.y >> 3) ^ cell[1]) & 31;
  m.people.step(!moves && !busy, [m.car.px, m.car.py], m.cam, m.traffic, m.car, moves && !busy);
  m.people.shoot(m.traffic);
  m.pickups.step(m.cam, !moves && !busy, [m.car.px, m.car.py]);
  m.people.tick(m.cam, m.car, m.traffic);
  m.list = [...m.traffic.show(m.cam), ...m.honk.show(m.cam), ...m.people.show(m.cam), ...m.pickups.show(m.cam, [m.car.px, m.car.py], busy), ...m.people.shown(m.cam)]
    .slice(0, 16); // the multiplexer lists sixteen
}

/** The player's car, as the program has it and as the model does. */
const signed = (lo, hi) => ((hi << 8) | lo) << 16 >> 16;
async function readCar(vice, L) {
  const b = await vice.read(L['car.pos_x'], 12), spin = await vice.read(L['car.spin'], 2);
  return {
    x: b[0] | (b[1] << 8) | (b[2] << 16), y: b[3] | (b[4] << 8) | (b[5] << 16), vx: signed(b[6], b[7]), vy: signed(b[8], b[9]),
    angle: b[10] | (b[11] << 8), spin: spin[0], spinWay: spin[1] & 0x80, // (only spin_way's top bit is the way)
    owed: (await vice.read(L['car.owed'], 1))[0],
  };
}
const carState = (c) => ({ x: c.x, y: c.y, vx: c.vx, vy: c.vy, angle: c.angle, spin: c.spin, spinWay: c.spinWay, owed: c.owed });

/** A pass in the models and in the program, and check they agree. */
async function pass(vice, L, m, bits, what) {
  step(m, bits);
  await vice.joystick(bits);
  await vice.runTo(L.ready);
  assert.deepEqual(await readCar(vice, L), carState(m.car), `the player's car ${what}`);
  assert.deepEqual(await camera(vice, L), [m.cam.x, m.cam.y], `the window ${what}`);
  assert.deepEqual(await readTraffic(vice, L, m.traffic.n), modelTraffic(m.traffic), `the traffic ${what}`);
  assert.deepEqual(await readHonk(vice, L), m.honk.state, `Big Honk ${what}`);
  assert.deepEqual(await readPeople(vice, L), m.people.state, `the passers-by ${what}`);
  assert.deepEqual(await readPickups(vice, L), m.pickups.state, `the pickups ${what}`);
}

/** At the top of a pass: the whole picture of the frame being shown, every sprite included. */
async function assertPicture(vice, L, m, what) {
  await vice.runTo(L['frame.bottom']);
  assert.deepEqual(await pictureMismatches(vice, m.cam.x, m.cam.y, spritesFor(m.car, m.cam, m.list)), [], `the picture ${what}`);
}

/** Every car on its lane: its position across its road is its direction's lane line. */
function assertInLanes(traffic, what) {
  for (const c of traffic.cars) {
    if (!c.on) continue;
    const across = c.dir & 1 ? c.px : c.py;
    assert.equal(across % 192, LANE[c.dir], `a car going ${c.dir} keeps to its lane ${what}`);
    assert.equal((c.dir & 1 ? c.x : c.y) & 255, 0, `exactly on the lane line ${what}`);
  }
}

// ---------- long drives ----------

const game = assemble('traffic');
const G = game.labels;

test('a long drive with traffic: every car as the model says every frame, on its lane, the picture right, no frame late', () =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(G.ready);
    const m = models(new Traffic());
    const missed = async () => (await vice.read(G['frame.missed'], 2)).readUInt16LE(0);
    await pass(vice, G, m, 0, 'first'); // the first frame after start can be missed: count from the second
    const before = await missed();
    let seed = 1987, bits = 0, most = 0;
    const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 16;
    for (let frame = 1; frame <= 1500; frame++) {
      if (frame % 12 === 1) bits = [JOY.UP, JOY.UP, JOY.UP | JOY.LEFT, JOY.UP | JOY.RIGHT, JOY.DOWN, 0, JOY.RIGHT | JOY.FIRE, JOY.UP | JOY.FIRE][random() & 7];
      if (frame % 50 === 0) {
        await vice.joystick(bits);
        await assertPicture(vice, G, m, `after ${frame - 1} frames`);
      }
      await pass(vice, G, m, bits, `after ${frame} frames`);
      assertInLanes(m.traffic, `after ${frame} frames`);
      most = Math.max(most, m.traffic.cars.filter((c) => c.on).length);
    }
    assert.equal(most, 5, 'there were five cars at once');
    assert.equal(await missed() - before, 0, 'no frame was late');
  }));

test('flat out east with traffic: the window keeps up and every frame is in time', (t) =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(G.ready);
    const m = models(new Traffic());
    const missed = async () => (await vice.read(G['frame.missed'], 2)).readUInt16LE(0);
    await pass(vice, G, m, 0, 'first');
    const before = await missed();
    let latest = 0;
    for (let frame = 1; frame <= 240; frame++) {
      step(m, JOY.UP);
      await vice.joystick(JOY.UP);
      await vice.runTo(G['frame.publish']);
      latest = Math.max(latest, ((await vice.registers()).LIN - 250 + 312) % 312);
      await vice.runTo(G.ready);
      assert.deepEqual(await readTraffic(vice, G, m.traffic.n), modelTraffic(m.traffic), `the traffic after ${frame} frames`);
    }
    t.diagnostic(`with traffic, the busiest pass was ready ${latest} raster lines after the bottom interrupt, of 312`);
    assert.equal(m.car.vx, C.TOP, 'at top speed');
    assert.equal(await missed() - before, 0, 'no frame was late');
  }));

// ---------- traffic among others: the player's car, and people ----------
// With no traffic of its own the tests can put cars where they like.

const placed = assemble('traffic-placed', { defs: { SPAWN: 0 } });
const P = placed.labels;

/** Put traffic cars into the program and the model. Each is { x, y, dir, cruise } in pixels; the rest as new. */
async function putTraffic(vice, m, cars, L = P) {
  const n = m.traffic.n, n1 = n + 1;
  const write = (name, at, bytes) => vice.write(L[`traffic.${name}`] + at, bytes);
  for (let i = 0; i < n; i++) {
    const c = cars[i];
    if (!c) {
      await write('on', i, [0]);
      m.traffic.cars[i] = new TrafficCar({ on: 0 });
      continue;
    }
    const car = new TrafficCar({ x: c.x << 8, y: c.y << 8, dir: c.dir, sp: c.sp ?? c.cruise, cruise: c.cruise, face: c.dir * 4, col: c.col ?? 5, patrol: c.patrol ?? 0 });
    m.traffic.cars[i] = car;
    await write('on', i, [1]);
    await write('pf', i, [0]);
    await write('pf', n1 + i, [0]);
    await write('pl', i, [c.x & 255]);
    await write('ph', i, [c.x >> 8]);
    await write('pl', n1 + i, [c.y & 255]);
    await write('ph', n1 + i, [c.y >> 8]);
    for (const [name, value] of Object.entries({ dir: car.dir, sp: car.sp, cruise: car.cruise, face: car.face, col: car.col, turn: 0xff, held: 0, ghost: 0, blocked: 0, entered: 0, wreck: 0, sink: 0 }))
      await write(name, i, [value]);
    await write('dlo', i, [(car.sp * 2) & 255]);
    await write('dhi', i, [(car.sp * 2) >> 8]);
  }
}

test('a car stops behind the player\'s car in its lane, waits, then gives up waiting and drives on', () =>
  withProgram(placed.prg, async (vice) => {
    await vice.runTo(P.ready);
    const m = models(new Traffic({ spawn: false }));
    await pass(vice, P, m, 0, 'first');
    // The player's car stands on the road from the start; a car comes up behind it in the eastbound lane, 8
    // pixels to one side of the player's.
    assert.equal(m.car.py - 192, 16);
    await putTraffic(vice, m, [{ x: m.car.px - 120, y: 192 + LANE[0], dir: 0, cruise: 150 }]);
    const c = m.traffic.cars[0];
    let stoppedAt = null, waited = 0;
    for (let frame = 1; frame <= 400 && c.px < m.car.px + 40; frame++) {
      await pass(vice, P, m, 0, `after ${frame} frames`);
      if (c.sp === 0) {
        stoppedAt ??= m.car.px - c.px;
        waited++;
      }
      if (frame === 150) await assertPicture(vice, P, m, 'with the car waiting');
    }
    assert.ok(stoppedAt >= T.AHEAD_MIN && stoppedAt <= T.AHEAD_MAX, `it stopped ${stoppedAt} pixels behind`);
    assert.ok(waited >= T.HELD - 10, `it waited ${waited} frames before giving up`);
    assert.ok(c.px >= m.car.px + 40, 'and then drove on past');
  }));

test('a car stops for someone standing in the road ahead of it in its lane, and drives on once they are gone', () =>
  withProgram(placed.prg, async (vice) => {
    await vice.runTo(P.ready);
    const m = models(new Traffic({ spawn: false }));
    await pass(vice, P, m, 0, 'first');
    // Someone standing in the eastbound lane, west of the player's car, and a car coming up behind them.
    const at = m.car.px - 70;
    assert.equal(People.kind(at, 192 + LANE[0]), ROADWAY);
    const p = await putPerson(vice, P, m.people, 3, { x: at, y: 192 + LANE[0], way: 1, spd: 0, wait: 255, jay: 1 });
    await putTraffic(vice, m, [{ x: at - 110, y: 192 + LANE[0], dir: 0, cruise: 150 }]);
    const c = m.traffic.cars[0];
    let stoppedAt = null;
    for (let frame = 1; frame <= 120; frame++) {
      await pass(vice, P, m, 0, `after ${frame} frames`);
      if (c.sp === 0) stoppedAt ??= p.px - c.px;
      if (frame === 100) await assertPicture(vice, P, m, 'with the car waiting for them');
    }
    assert.ok(stoppedAt !== null && stoppedAt >= 1 && stoppedAt <= T.P_AHEAD, `it stopped ${stoppedAt} pixels short of them`);
    assert.ok(c.px < p.px, 'and has not driven through them');
    // They go (as if far off): the car drives on.
    m.people.people[3].on = 0;
    await vice.write(P['people.on'] + 3, [0]);
    for (let frame = 1; frame <= 120 && c.px < at + 20; frame++) await pass(vice, P, m, 0, `after they went, ${frame} frames`);
    assert.ok(c.px >= at + 20, 'and drove on past where they stood');
  }));

test('a car is solid for a passer-by: they stop short of it, wait, step round its nearer end and carry on', () =>
  withProgram(placed.prg, async (vice) => {
    await vice.runTo(P.ready);
    const m = models(new Traffic({ spawn: false }));
    await pass(vice, P, m, 0, 'first');
    // A car left standing in the eastbound lane, and someone walking east along the lane towards it.
    const x0 = m.car.px - 80, y0 = 192 + LANE[0];
    await putTraffic(vice, m, [{ x: x0, y: y0, dir: 0, cruise: 0, wreck: 1 }]);
    const p = await putPerson(vice, P, m.people, 1, { x: x0 - 30, y: y0, way: 0, spd: 100, wait: 255, jay: 1 });
    const inside = () => Math.abs(p.px - x0) <= PEOPLE.CAR_LONG - 3 && Math.abs(p.py - y0) <= PEOPLE.CAR_SHORT - 3;
    let stood = 0, aside = 0, stoppedAt = null;
    for (let frame = 1; frame <= 400 && p.px < x0 + 20; frame++) {
      const was = p.x;
      await pass(vice, P, m, 0, `after ${frame} frames`);
      assert.ok(!inside(), `never inside the car, after ${frame} frames`);
      if (p.stall) stood++;
      if (p.aside) aside = p.aside;
      if (p.stuck && stoppedAt === null) stoppedAt = x0 - p.px;
      if (frame === 60) await assertPicture(vice, P, m, 'with them waiting by the car');
      assert.ok(p.x >= was, 'never back the way they came');
    }
    assert.ok(stoppedAt !== null && stoppedAt <= PEOPLE.CAR_LONG + PEOPLE.TREAD + 1, `they stopped ${stoppedAt} pixels short of its middle`);
    assert.ok(stood >= PEOPLE.HALT - 1, `and stood (${stood} of their turns)`);
    assert.equal(aside, 1 + 1, 'then stepped round it, to the south: they were no higher than its middle');
    assert.ok(p.px >= x0 + 20, 'and carried on east past it');
    assert.equal(p.way, 0);
  }));

test('someone ready to cross a road walks over it, as the model says', () =>
  withProgram(placed.prg, async (vice) => {
    await vice.runTo(P.ready);
    const m = models(new Traffic({ spawn: false }));
    await pass(vice, P, m, 0, 'first');
    // On the pavement south of the street the player's car is on, facing north across it, ready to cross.
    const x = m.car.px - 40;
    let y = 192 + 40;
    while (People.kind(x, y) === ROADWAY) y += 4;
    const p = await putPerson(vice, P, m.people, 2, { x, y, way: 3, spd: 120, wait: 255, jay: 1 });
    let onRoad = 0;
    for (let frame = 1; frame <= 400; frame++) {
      await pass(vice, P, m, 0, `after ${frame} frames`);
      if (p.on && People.kind(p.px, p.py) === ROADWAY) onRoad++;
    }
    assert.ok(onRoad > 20, `they were on the road (${onRoad} frames)`);
  }));

// ---------- the player's car running into traffic ----------

test('running into a car hard: the car is a wreck, knocked on ahead, and the player\'s car goes on slower', () =>
  withProgram(placed.prg, async (vice) => {
    await vice.runTo(P.ready);
    const m = models(new Traffic({ spawn: false }));
    await pass(vice, P, m, 0, 'first');
    // A car driving east 40 pixels ahead in the next lane over, close enough to hit, slower than the player.
    await putTraffic(vice, m, [{ x: m.car.px + 40, y: 192 + LANE[0], dir: 0, cruise: 120 }]);
    const c = m.traffic.cars[0];
    let frame = 0;
    let before = 0;
    while (!c.wreck && frame < 200) {
      before = m.car.vx;
      await pass(vice, P, m, JOY.UP, `after ${++frame} frames`);
    }
    assert.equal(c.wreck, 1, 'hit hard, it is a wreck');
    assert.ok(m.car.vx > 0.2 * before && m.car.vx < 0.3 * before, 'and the player\'s car goes on, at about a quarter');
    assert.equal(m.car.spin, 0, 'square on: it does not spin');
    for (let k = 1; k <= 20; k++) await pass(vice, P, m, 0, `${k} frames after the crash`);
    assert.equal(c.sp, 0, 'the wreck has rolled to a stop');
    await assertPicture(vice, P, m, 'after the crash');
  }));

test('running into a car off square: the player\'s car spins the way the push turns it, and the tyres stop it', () =>
  withProgram(placed.prg, async (vice) => {
    await vice.runTo(P.ready);
    const m = models(new Traffic({ spawn: false }));
    // Facing a sixteenth of a turn clockwise from east (down and right), at a car standing in the lane ahead.
    m.car.angle = 0x1000;
    await vice.write(P['car.angle'], [0x00, 0x10]);
    await pass(vice, P, m, 0, 'first');
    await putTraffic(vice, m, [{ x: m.car.px + 40, y: 192 + LANE[0], dir: 0, cruise: 0 }]);
    let frame = 0;
    while (!m.car.spin && frame < 60) await pass(vice, P, m, JOY.UP, `after ${++frame} frames`);
    assert.ok(m.car.spin > 20, `it spins after the crash (${m.car.spin})`);
    const before = m.car.angle, way = m.car.spinWay ? -1 : 1;
    let turned = 0;
    for (frame = 1; m.car.spin && frame <= 50; frame++) {
      const angle = m.car.angle;
      await pass(vice, P, m, 0, `${frame} frames into the spin`);
      turned += (((m.car.angle - angle) * way) & 0xffff) < 0x8000 ? 1 : 0;
    }
    assert.equal(m.car.spin, 0, 'the tyres stop the spin');
    assert.ok(frame <= 36, `within about 0.7 s (${frame} frames)`);
    assert.ok(turned >= frame - 1, 'always the one way');
    assert.notEqual(m.car.angle, before, 'and it turned with the stick let go');
    await assertPicture(vice, P, m, 'after the spin');
  }));

/**
 * A car standing at `at` (dir, and more of putTraffic's), hit by the player's car, which is put to moving at v (1/256
 * pixel a frame) that way, east or if `down` south, and pointing so. Gives back the car, once it is a wreck.
 */
async function struck(vice, m, at, v, down = false) {
  await putTraffic(vice, m, [{ cruise: 0, ...at }]);
  Object.assign(m.car, { angle: down ? 0x4000 : 0, vx: down ? 0 : v, vy: down ? v : 0 });
  await vice.write(P['car.angle'], [0, down ? 0x40 : 0]);
  await vice.write(P[down ? 'car.vel_y' : 'car.vel_x'], [v & 255, v >> 8]);
  const [c] = m.traffic.cars;
  for (let k = 1; k <= 30 && !c.wreck; k++) await pass(vice, P, m, 0, `${k} frames on the way to it`);
  assert.equal(c.wreck, 1, 'hit hard');
  return c;
}

test('a car hit in its side slides sideways as it lies, and rolls to a stop', () =>
  withProgram(placed.prg, async (vice) => {
    await vice.runTo(P.ready);
    const m = models(new Traffic({ spawn: false }));
    await pass(vice, P, m, 0, 'first');
    const x = m.car.px + 30, c = await struck(vice, m, { x, y: m.car.py, dir: 1 }, 700);
    for (let k = 1; k <= 40; k++) await pass(vice, P, m, 0, `${k} frames after the crash`);
    assert.deepEqual([c.sp, c.face], [0, 4], 'standing, and still facing south');
    assert.ok(c.px > x + 8, `pushed east (${c.px - x} pixels)`);
    assert.ok(m.car.px < c.px - T.BOX_SHORT, 'the player\'s car behind it');
    await assertPicture(vice, P, m, 'the car lying across the street');
  }));

test('a car knocked at a building stops on the pavement, short of the wall, however often it is hit', () =>
  withProgram(placed.prg, async (vice) => {
    await vice.runTo(P.ready);
    const m = models(new Traffic({ spawn: false }));
    await pass(vice, P, m, 0, 'first');
    const wallAt = (x, y) => assets.tiles[5 * 256 + assets.map[(y >> 4) * MAP_SIZE + (x >> 4)]] === C.WALL;
    let wall = m.car.py;
    while (!wallAt(m.car.px, wall)) wall++;
    const at = { x: m.car.px, y: m.car.py + 24, dir: 0 };
    for (let hit = 1; hit <= 3; hit++) {
      const c = await struck(vice, m, at, 1000, true);
      for (let k = 1; k <= 30; k++) await pass(vice, P, m, 0, `${k} frames after hit ${hit}`);
      assert.equal(c.sp, 0, 'it has stopped');
      assert.ok(c.py + T.BOX_SHORT < wall, `hit ${hit}: clear of the wall (at ${c.py}, the wall from ${wall})`);
      at.y = c.py;
      // The player's car back to where it was, for another go at it.
      m.car.y = (c.py - 26) << 8;
      await vice.write(P['car.pos_y'], [0, m.car.py & 255, m.car.py >> 8]);
    }
  }));

test('the heavier the car hit, the less it is pushed: a police car less than another, the limo least', () =>
  withProgram(placed.prg, async (vice) => {
    // The shifts against the design's shares, 1.3 * 0.85 / (0.85 + m) of the speed.
    for (const [name, { by, half }] of Object.entries(PUSH))
      assert.ok(Math.abs(by(200) / 800 / half - 1) < 0.07, `${name}: ${by(200) / 800}, the design's ${half}`);
    await vice.runTo(P.ready);
    const m = models(new Traffic({ spawn: false }));
    await pass(vice, P, m, 0, 'first');
    const start = m.car.x, pushed = [];
    for (const kind of ['car', 'police', 'limo']) {
      m.car.x = start;
      await vice.write(P['car.pos_x'], [start & 255, (start >> 8) & 255, start >> 16]);
      m.traffic.limo = m.pickups.job.limo = kind === 'limo' ? 0 : 0xff;
      await vice.write(K.LIMO_VARS, [m.traffic.limo]);
      const police = kind === 'police' ? 1 : 0;
      await vice.write(P['police.patrol'], [police]);
      const c = await struck(vice, m, { x: m.car.px + 24, y: m.car.py, dir: 0, patrol: police }, 700);
      pushed.push(c.sp);
      for (let k = 1; k <= 25; k++) await pass(vice, P, m, 0, `${k} frames after hitting the ${kind}`);
    }
    assert.ok(pushed[0] > pushed[1] && pushed[1] > pushed[2], `pushed off at ${pushed}`);
  }));

test('nudging a car slowly: the player\'s car bounces off, and the car is no wreck', () =>
  withProgram(placed.prg, async (vice) => {
    await vice.runTo(P.ready);
    const m = models(new Traffic({ spawn: false }));
    await pass(vice, P, m, 0, 'first');
    await putTraffic(vice, m, [{ x: m.car.px + 22, y: 192 + LANE[0], dir: 0, cruise: 0 }]); // standing
    let frame = 0;
    while (m.car.vx >= 0 && frame < 60) await pass(vice, P, m, JOY.UP, `after ${++frame} frames`);
    assert.ok(m.car.vx < 0, 'it bounced');
    assert.equal(m.traffic.cars[0].wreck, 0, 'too slowly to wreck it');
    for (let k = 1; k <= 30; k++) await pass(vice, P, m, JOY.UP, `pushing on, ${k} frames`);
    assert.ok(m.car.px < m.traffic.cars[0].px - 12, 'and it cannot push through');
  }));

test('a car that has driven into the player\'s car does not hold it: it drives out', () =>
  withProgram(placed.prg, async (vice) => {
    await vice.runTo(P.ready);
    const m = models(new Traffic({ spawn: false }));
    await pass(vice, P, m, 0, 'first');
    // Standing right behind and against the player's car, as if it had driven into it.
    await putTraffic(vice, m, [{ x: m.car.px - 3, y: 192 + LANE[0], dir: 0, cruise: 0 }]);
    const x0 = m.car.px;
    for (let frame = 1; frame <= 30; frame++) await pass(vice, P, m, JOY.UP, `after ${frame} frames`);
    assert.ok(m.car.px > x0 + 20, `it drove out (${m.car.px - x0} pixels)`);
    assert.ok(m.car.vx > 0, 'without bouncing');
  }));

// ---------- the multiplexer ----------
// Sixteen cars, standing where the tests put them, so that sprites have to be shared.

const many = assemble('traffic-many', { defs: { SPAWN: 0, CARS: 16 } });
const M = many.labels;

/** Put the player's car standing still at pixel (x, y), with the window on it, in the program and the models. */
async function putPlayer(vice, m, x, y) {
  m.car = new Car(x, y);
  const cx = x - CENTRE_X, cy = y - CENTRE_Y;
  const cell = m.cam.cell;
  m.cam = new Camera(cx, cy);
  m.cam.cell = cell; // the program finds the window in another character and draws a new screen, as this will
  await vice.write(M['car.pos_x'], [0, x & 255, x >> 8, 0, y & 255, y >> 8, 0, 0, 0, 0, 0, 0]);
  await vice.write(M['car.inside'], [1]);
  await vice.write(M['car.owed'], [0]);
  await vice.write(M.cam_lo, [cx & 255, cy & 255]);
  await vice.write(M.cam_hi, [cx >> 8, cy >> 8]);
  await vice.write(M.busy, [0]);
}

/** Cars standing still (cruise 0) at pixel positions relative to the window's top left corner. */
const standing = (m, list) => list.map(([dx, dy, dir, col]) => ({ x: m.cam.x + dx, y: m.cam.y + dy, dir, cruise: 0, col }));

/** Passes until the window is drawn where it was put. */
async function settle(vice, m, frames = 3) {
  for (let i = 0; i < frames; i++) await pass(vice, M, m, 0, `after setting up (${i + 1})`);
}

test('sixteen cars down the screen share sprites 1-7: every pixel is right', () =>
  withProgram(many.prg, async (vice) => {
    await vice.runTo(M.ready);
    const m = models(new Traffic({ cars: 16, spawn: false }));
    await pass(vice, M, m, 0, 'first');
    await putPlayer(vice, m, 296, 208);
    // Five rows of three, 30 lines apart, and one more: never more than seven in any 21 lines, but sixteen in
    // all, so the multiplexer's interrupts reuse sprites as they go down. Some partly off the left and right
    // edges, and one partly above the top, which the borders hide.
    const at = [];
    for (let row = 0; row < 5; row++) for (let k = 0; k < 3; k++) at.push([-4 + k * 140 + row * 7, 2 + row * 30, (row + k) & 3, [3, 4, 5, 7, 8, 10, 13, 14][(row * 3 + k) & 7]]);
    at.push([200, -6, 1, 13]);
    await putTraffic(vice, m, standing(m, at), M);
    await settle(vice, m);
    assert.equal(plan(m.list).length, 16, 'all sixteen shown');
    for (let frame = 0; frame < 3; frame++) {
      await vice.joystick(0);
      await assertPicture(vice, M, m, `frame ${frame + 1}`);
      await pass(vice, M, m, 0, `frame ${frame + 1}`);
    }
  }));

test('when more than seven are level with each other, the ones left out take turns', () =>
  withProgram(many.prg, async (vice) => {
    await vice.runTo(M.ready);
    const m = models(new Traffic({ cars: 16, spawn: false }));
    await pass(vice, M, m, 0, 'first');
    await putPlayer(vice, m, 296, 208);
    // Ten in a row across the top of the window: seven sprites for ten cars.
    await putTraffic(vice, m, standing(m, Array.from({ length: 10 }, (_, k) => [14 + k * 30, 30, 0, [3, 4, 5, 7, 8, 10, 13, 14, 3, 4][k]])), M);
    await settle(vice, m);
    const seen = new Set();
    for (let frame = 0; frame < 12; frame++) {
      const shown = plan(m.list).filter((s) => s.pointer !== ARROW_SPRITE); // (the arrow to a J is lower down)
      assert.equal(shown.length, 7, 'seven of the ten');
      shown.forEach((s) => seen.add(s.x));
      await vice.joystick(0);
      await assertPicture(vice, M, m, `frame ${frame + 1}`);
      await pass(vice, M, m, 0, `frame ${frame + 1}`);
    }
    assert.equal(seen.size, 10, 'every one of the ten was shown in some frame');
  }));

test('of two things listed at the same place, the one listed later is in front, where the count of sprites goes round too', () =>
  withProgram(many.prg, async (vice) => {
    await vice.runTo(M.ready);
    // A list as police.lit_hit and heli.lit make it: a thing, then one to be over it at the same place (OVER),
    // the first such pair where sprite 1 is followed by sprite 7 (wrap), the next where it is not; and a
    // pair with no OVER listed the same way, which counts down as well.
    const OVER = 0x40;
    const list = [
      ...[60, 70, 75, 80, 82, 85].map((y, k) => ({ y, x: 40 + 40 * k, pointer: CAR_SPRITE + k, colour: 3 + k })),
      { y: 100, x: 270, pointer: CAR_SPRITE + 8, colour: 1 }, { y: 100, x: 270, pointer: CAR_SPRITE + 9, colour: 10 | OVER },
      { y: 150, x: 300, pointer: CAR_SPRITE + 10, colour: 6 | 0x80 }, { y: 150, x: 300, pointer: CAR_SPRITE + 11, colour: 15 | OVER },
      { y: 190, x: 60, pointer: CAR_SPRITE + 12, colour: 1 }, { y: 190, x: 60, pointer: CAR_SPRITE + 13, colour: 7 },
    ];
    await vice.runTo(M['sprites.plan']);
    for (const [name, f] of [['u_y', (s) => s.y], ['u_xl', (s) => s.x & 255], ['u_xh', (s) => s.x >> 8], ['u_p', (s) => s.pointer], ['u_c', (s) => s.colour]])
      await vice.write(M[`sprites.${name}`], list.map(f));
    await vice.write(M['sprites.n'], [list.length]);
    await vice.runTo(M['sprites.done']);
    const [nxt] = await vice.read(M['sprites.nxt'], 1);
    const read = async (name) => [...(await vice.read(M[`sprites.${name}`] + nxt, list.length))];
    const [hw, y, x, p, c, hi] = await Promise.all(['b_hw', 'b_y', 'b_x', 'b_p', 'b_c', 'b_hi'].map(read));
    const want = plan(list);
    assert.equal(want.length, list.length, 'all of them kept');
    assert.deepEqual(want.map((s, k) => [hw[k], y[k], x[k] + (hi[k] ? 256 : 0), p[k], c[k]]), want.map((s) => [s.hw, s.y, s.x, s.pointer, s.colour]), 'the plan, as the model makes it');
    const front = (at) => want.filter((s) => s.y === at).sort((a, b) => a.hw - b.hw)[0];
    assert.deepEqual([front(100).pointer, front(150).pointer, front(190).pointer], [CAR_SPRITE + 9, CAR_SPRITE + 11, CAR_SPRITE + 13], 'the one listed later in front, each time');
    assert.deepEqual(want.filter((s) => s.y === 100).map((s) => s.hw), [1, 7], 'the first pair where the count goes round');
  }));

for (let scroll = 0; scroll < 8; scroll++)
  test(`at the bottom of the city with fine scroll ${scroll}: cars go before their sprites reach the black band`, () =>
    withProgram(many.prg, async (vice) => {
      await vice.runTo(M.ready);
      const m = models(new Traffic({ cars: 16, spawn: false }));
      await pass(vice, M, m, 0, 'first');
      await putPlayer(vice, m, 296, 200 + scroll); // on the road; the window's fine scroll follows
      // Each way the car can face, once as low as it can be shown and once a line lower, which must not show.
      const at = [];
      [0, 1, 2, 3].forEach((dir, k) => {
        const lowest = LOWEST - 10; // from the window's top: LOWEST counts from 10 above it
        at.push([30 + k * 70, lowest, dir, [3, 5, 7, 14][k]], [62 + k * 70, lowest + 1, dir, [4, 8, 10, 13][k]]);
      });
      await putTraffic(vice, m, standing(m, at), M);
      await settle(vice, m);
      assert.equal(plan(m.list).length, 4, 'the four as low as they go are shown, the four below them are not');
      await vice.joystick(0);
      await assertPicture(vice, M, m, `with fine scroll ${scroll}`);
    }));
