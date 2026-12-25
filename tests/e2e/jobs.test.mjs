// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the jobs (src/jobs.asm): the deliveries, SKATE OR DIE and EXECUTIVE TRANSPORT.
//
// The real program runs in VICE, held frame by frame to the model (pickups-model.mjs, whose slots after the pickups
// are the J's and the X), with what the panel's second row says, what the message says, and the money.
//
// The deliveries come first, with what every job has: a J starts it, the panel's second row counts it down, it is
// paid or botched, and the J's come back. SKATE OR DIE has no X but skaters to
// kill, and EXECUTIVE TRANSPORT a limo to steal first.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOY } from './vice.mjs';
import { ARROW_SPRITE, SIGN_SPRITE, assemble, readPanel, screenText, withProgram } from './game.mjs';
import { World, assertPicture, pass, putCar, putOnFoot, putTrafficCar } from './play.mjs';
import { K } from './pickups-model.mjs';
import { P, putPerson } from './people-model.mjs';
import { putHeat } from './heat-model.mjs';

// ---------- the set-up ----------

const game = assemble('jobs', { defs: { SPAWN: 0, HONK: 0 } });
const L = game.labels;

const run = (body) =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(L.ready);
    const w = new World({ honk: false, traffic: { spawn: false } });
    await pass(vice, L, w, 0, 'first');
    for (let i = 0; i < K.COUNT; i++) { // (the pickups away for long, so that only the jobs pay)
      Object.assign(w.pickups.items[i], { kind: K.AWAY, back: 255 });
      await vice.write(L['pickups.kind'] + i, [K.AWAY]);
      await vice.write(L['pickups.back'] + i, [255]);
    }
    await body(vice, w);
  });

async function hold(vice, w, bits, frames, what) {
  for (let i = 1; i <= frames; i++) await pass(vice, L, w, bits, `${what}, frame ${i}`);
}

// The money, the panel's second row, and the whole of the message, which the panel may be scrolling.
const bcd = (b) => (b >> 4) * 10 + (b & 15);
const money = async (vice) => {
  const m = await vice.read(L['status.money'], 3);
  return bcd(m[0]) + 100 * bcd(m[1]) + 10000 * bcd(m[2]);
};
const row2 = async (vice) => (await readPanel(vice))[1];
const message = async (vice) => screenText(await vice.read(L.msg_buf, 64));

/** The middle of slot i's tile, in pixels. */
const middle = (i, w) => [w.pickups.items[i].col * 16 + 8, w.pickups.items[i].row * 16 + 8];

/** The player put on foot on slot i's marker, until the model has it reached (a few frames). */
async function reach(vice, w, i, what) {
  const kind = w.pickups.items[i].kind, [x, y] = middle(i, w);
  await putOnFoot(vice, L, w, x, y, 6);
  for (let n = 1; n <= 6 && w.pickups.items[i].kind === kind; n++) await pass(vice, L, w, 0, `${what}, ${n} frames`);
  assert.notEqual(w.pickups.items[i].kind, kind, `${what}: reached`);
}

/** Start the job at the first J (whichever job is next). */
const startJob = (vice, w, what = 'at a J') => reach(vice, w, K.J_FIRST, what);

/** Job n next, in the program and the model. */
async function putNext(vice, w, n) {
  await vice.write(K.JOB_VARS + 64, [n]);
  w.pickups.job.next = n;
}

// ---------- deliveries ----------

test('at the start: five J\'s where the browser game has them, no X, the panel says there is no job, the arrow points to the nearest J', () =>
  run(async (vice, w) => {
    const js = w.pickups.items.slice(K.J_FIRST, K.J_FIRST + 5);
    assert.deepEqual(js.map((p) => [p.col, p.row, p.kind]), K.J_COL.map((c, j) => [c, K.J_ROW[j], K.KIND_J]));
    assert.equal(w.pickups.items[K.DROP].kind, K.AWAY, 'no X');
    assert.equal(await row2(vice), 'NO JOB. FOLLOW THE ARROW TO A "J".');
    await hold(vice, w, 0, 9, 'a round of the pickups');
    const a = w.pickups.arrow;
    assert.ok(a && a.colour === K.WHITE && !a.sign, 'the arrow, white, with no S');
    assert.ok(w.list.some((s) => s.pointer === ARROW_SPRITE) && !w.list.some((s) => s.pointer === SIGN_SPRITE));
    await assertPicture(vice, L, w, 'the arrow to the nearest J');
  }));

test('a J in sight is the marker with a J, flashing; reached, the job starts: the J\'s go, an X is put 650-1300 pixels away on a pavement, the panel has its title and time', () =>
  run(async (vice, w) => {
    const [x, y] = middle(K.J_FIRST, w);
    await putOnFoot(vice, L, w, x, y + 40, 6); // (in sight, out of reach)
    await hold(vice, w, 0, 12, 'by a J');
    const marker = w.list.filter((s) => s.pointer === K.MARKER);
    assert.equal(marker.length, 1, 'the J in the list');
    const frame = await vice.read(L.MARKER_FRAMES, 64);
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((j) => frame[6 * 3 + 1 + 3 * j]), [0x6a, 0x56, 0x56, 0x56, 0x56, 0x96, 0x69, 0x55], 'its letter: J');
    await assertPicture(vice, L, w, 'the J');
    await pass(vice, L, w, 0, 'after the picture'); // (assertPicture leaves the program part way into a pass)
    await startJob(vice, w);
    for (let j = 0; j < 5; j++) assert.equal(w.pickups.items[K.J_FIRST + j].kind, K.AWAY, `J ${j} gone`);
    const drop = w.pickups.items[K.DROP];
    assert.equal(drop.kind, K.KIND_X);
    const [dx, dy] = [Math.abs(drop.col - (x >> 4)), Math.abs(drop.row - (y >> 4))];
    const d = Math.max(dx, dy) + (Math.min(dx, dy) >> 1);
    assert.ok(d >= K.NEAR && d <= K.FAR, `the X ${d} tiles away (${drop.col}, ${drop.row})`);
    assert.equal(w.pickups.said.at(-1), 'job');
    assert.match(await message(vice), /^DELIVER THE "PIZZA"\. DO NOT OPEN THE "PIZZA"\./);
    await hold(vice, w, 0, 2, 'started');
    assert.equal(await row2(vice), 'PIZZA? SURE.                       1:10');
    await hold(vice, w, 0, 50, 'a second');
    assert.equal(await row2(vice), 'PIZZA? SURE.                       1:09');
    await hold(vice, w, 0, 18, 'a round');
    const a = w.pickups.arrow;
    assert.ok(a && !a.sign && [K.WHITE, K.YELLOW].includes(a.colour), 'the arrow to the X, white or yellow');
    const colours = new Set();
    for (let i = 0; i < 18; i++) {
      await pass(vice, L, w, 0, `flashing, ${i + 1} frames`);
      colours.add(w.pickups.arrow.colour);
    }
    assert.deepEqual([...colours].sort(), [K.WHITE, K.YELLOW], 'flashing white and yellow, a round each');
  }));

test('the X reached in time pays the job, says so, and the J\'s come back with the next job; a lap pays half as much again', () =>
  run(async (vice, w) => {
    const before = await money(vice);
    await startJob(vice, w);
    await hold(vice, w, 0, 30, 'on the way');
    await reach(vice, w, K.DROP, 'at the X');
    assert.equal(w.pickups.said.at(-1), 'done');
    assert.equal(await money(vice), before + 1500, 'paid $1500');
    assert.match(await message(vice), /^JOB DONE\. \+\$1500 \(UNDECLARED\)/);
    assert.equal(w.pickups.items[K.DROP].kind, K.AWAY, 'the X gone');
    for (let j = 0; j < 5; j++) assert.equal(w.pickups.items[K.J_FIRST + j].kind, K.KIND_J, `J ${j} back`);
    await hold(vice, w, 0, 2, 'done');
    assert.equal(await row2(vice), 'NO JOB. FOLLOW THE ARROW TO A "J".');
    assert.equal(w.pickups.job.next, 1, 'SKATE OR DIE next (its own test, below)');
    // Past it, consulting, $2500; then pizza again, a lap on: $1500 + $750.
    await putNext(vice, w, 3);
    await startJob(vice, w, 'the fourth');
    assert.match(await message(vice), /^BRING THE ENVELOPE TO THE DROP\./);
    await hold(vice, w, 0, 2, 'started');
    assert.equal(await row2(vice), 'CONSULTING FEE                     1:00');
    await reach(vice, w, K.DROP, 'its X');
    assert.equal(await money(vice), before + 1500 + 2500, 'paid $2500');
    await startJob(vice, w, 'a lap on');
    await reach(vice, w, K.DROP, 'its X');
    assert.equal(await money(vice), before + 1500 + 2500 + 2250, 'paid $2250');
    assert.match(await message(vice), /^JOB DONE\. \+\$2250/);
    assert.deepEqual(w.pickups.paid, [0x1500, 0x2500, 0x2250]);
  }));

test('out of time, the job is botched: the J\'s come back, the same job next; the time goes red under 15 seconds', () =>
  run(async (vice, w) => {
    await startJob(vice, w);
    const [x, y] = middle(K.J_FIRST, w);
    await putOnFoot(vice, L, w, x, y + 40, 6); // (off the J: there, a J that comes back is reached again)
    // Ten seconds left, in the program and the model.
    await vice.write(K.JOB_VARS + 3 * 64, [0]);
    await vice.write(K.JOB_VARS + 4 * 64, [0x10]);
    Object.assign(w.pickups.job, { mins: 0, secs: 0x10 });
    await hold(vice, w, 0, 60, 'running out');
    const ink = await vice.read(0xd800 + 21 * 40 + 40 + 35, 4);
    const [half] = await vice.read(K.JOB_VARS + 6 * 64, 1);
    assert.deepEqual([...ink].map((c) => c & 15), Array(4).fill(half ? 2 : 7), 'red every other half second');
    for (let i = 1; i <= 11 * 50 && w.pickups.job.on; i++) await pass(vice, L, w, 0, `running out, ${i} frames`);
    assert.equal(w.pickups.said.at(-1), 'botched');
    assert.match(await message(vice), /^JOB BOTCHED\. TIME IS MONEY AND YOU HAVE NEITHER\./);
    for (let j = 0; j < 5; j++) assert.equal(w.pickups.items[K.J_FIRST + j].kind, K.KIND_J, `J ${j} back`);
    assert.equal(w.pickups.job.next, 0, 'the same job next');
    await hold(vice, w, 0, 2, 'botched');
    assert.equal(await row2(vice), 'NO JOB. FOLLOW THE ARROW TO A "J".');
  }));

test('with heat, at the wheel, the arrow points to the paint shop as ever, with its S', () =>
  run(async (vice, w) => {
    await putHeat(vice, L, w.heat, { level: 2, points: 2 * 25 });
    await hold(vice, w, 0, 18, 'with heat');
    const a = w.pickups.arrow;
    assert.ok(a && a.sign && a.colour === K.CYAN, 'to the shop');
  }));

// ---------- SKATE OR DIE ----------

test('SKATE OR DIE: no X and no arrow, half the passers-by who come are skaters, each skater the player kills counts on row 2, and the third pays $2000', () =>
  run(async (vice, w) => {
    await putNext(vice, w, 1);
    await startJob(vice, w);
    for (let j = 0; j < 5; j++) assert.equal(w.pickups.items[K.J_FIRST + j].kind, K.AWAY, `J ${j} gone`);
    assert.equal(w.pickups.items[K.DROP].kind, K.AWAY, 'no X');
    assert.equal(w.pickups.job.odds, K.KILL_ODDS, 'half the passers-by who come are skaters');
    assert.equal(w.pickups.said.at(-1), 'job');
    assert.match(await message(vice), /^FLATTEN 3 SKATER DUDES\. THE PAVEMENT THANKS YOU\./);
    await hold(vice, w, 0, 2, 'started');
    assert.equal(await row2(vice), 'SKATE OR DIE   0/3                 1:50');
    await hold(vice, w, 0, 18, 'a round');
    assert.equal(w.pickups.arrow, null, 'no arrow');
    assert.ok(!w.list.some((s) => s.pointer === ARROW_SPRITE));
    // With a knife, on the pavement facing north: someone else stabbed is not counted, a skater is.
    await vice.write(L['status.knife'], [1]);
    w.pickups.knife = 1;
    await putOnFoot(vice, L, w, 40, 150, 6);
    await hold(vice, w, 0, P.STAB_WAIT, 'put on the pavement');
    const stab = async (col, what) => {
      const p = await putPerson(vice, L, w.people, 3, { x: 40, y: 150 - P.STAB_REACH, way: 1, spd: 0, col, wait: 255 });
      await pass(vice, L, w, JOY.FIRE, what);
      assert.equal(p.down, P.DOWN_TIME - 1, `${what}: killed`);
      await pass(vice, L, w, 0, `${what}: let go`);
      await hold(vice, w, 0, P.STAB_WAIT, `${what}: ready again`);
    };
    await stab(3, 'a passer-by');
    assert.equal(await row2(vice), 'SKATE OR DIE   0/3                 1:49', 'not counted');
    const before = await money(vice); // (after what the passer-by may have dropped)
    await stab(P.SKATER, 'a skater');
    assert.match(await row2(vice), /^SKATE OR DIE   1\/3 /);
    await stab(P.SKATER, 'a second');
    assert.match(await row2(vice), /^SKATE OR DIE   2\/3 /);
    assert.equal(w.pickups.job.on, 1, 'not done yet');
    await stab(P.SKATER, 'the third');
    assert.equal(w.pickups.said.at(-1), 'done');
    assert.equal(await money(vice), before + 2000, 'paid $2000');
    assert.match(await message(vice), /^JOB DONE\. \+\$2000 \(UNDECLARED\)/);
    assert.equal(w.pickups.job.next, 2, 'EXECUTIVE TRANSPORT next');
    assert.equal(w.pickups.job.odds, K.RIDER_ODDS, 'the skaters as few as ever');
    for (let j = 0; j < 5; j++) assert.equal(w.pickups.items[K.J_FIRST + j].kind, K.KIND_J, `J ${j} back`);
    assert.equal(await row2(vice), 'NO JOB. FOLLOW THE ARROW TO A "J".');
  }));

// ---------- EXECUTIVE TRANSPORT ----------

/** EXECUTIVE TRANSPORT started at the first J: the limo, where it is in the traffic's tables. */
async function startLimo(vice, w) {
  await putNext(vice, w, 2);
  await startJob(vice, w);
  return w.pickups.job.limo;
}

/** Into car `slot`: on foot beside it, then fire with the stick centred. */
async function getIn(vice, w, slot) {
  const c = w.traffic.cars[slot];
  await putOnFoot(vice, L, w, c.px, c.py + 12, 6);
  await hold(vice, w, 0, 2, 'beside it');
  await pass(vice, L, w, JOY.FIRE, 'fire: in');
  assert.equal(w.player.on, 0, 'in the car');
  await pass(vice, L, w, 0, 'let go');
}

test('EXECUTIVE TRANSPORT: the limo parked 500-1100 pixels away, white, with no driver, its ! a tile north; getting in is 10 heat and NICE LIMO, and the X goes to the chop shop', () =>
  run(async (vice, w) => {
    const slot = await startLimo(vice, w), p = w.pickups, mark = p.items[K.DROP];
    assert.match(await message(vice), /^BORROW THE MAYOR'S LIMO\. BRING IT TO THE CHOP SHOP\./);
    await hold(vice, w, 0, 2, 'started');
    assert.match(await row2(vice), /^EXECUTIVE TRANSPORT +2:40$/);
    assert.equal(mark.kind, K.KIND_LIMO, 'the !');
    assert.equal(slot, 0, 'in the lowest free place');
    const limo = w.traffic.cars[slot];
    assert.deepEqual([limo.px, limo.py], [mark.col * 16 + 8, (mark.row + 1) * 16 + 8], 'the ! a tile north of it');
    assert.deepEqual([limo.col, limo.wreck, limo.cruise, limo.sp, limo.face], [K.WHITE, 1, 0, 0, 0], 'white, standing, facing east');
    const a = Math.abs(mark.col - K.J_COL[0]), b = Math.abs(mark.row + 1 - K.J_ROW[0]), d = Math.max(a, b) + (Math.min(a, b) >> 1);
    assert.ok((d >= 31 && d <= 69) || (mark.col === K.HALL[0] && mark.row + 1 === K.HALL[1]), `${d} tiles away`);
    await hold(vice, w, 0, 40, 'far away, kept');
    assert.equal(w.traffic.cars[slot].on, 1, 'the limo stays however far the player is');
    // The ! is nothing to walk onto.
    await putOnFoot(vice, L, w, mark.col * 16 + 8, mark.row * 16 + 8, 6);
    await hold(vice, w, 0, 6, 'on the !');
    assert.equal(mark.kind, K.KIND_LIMO, 'still the !');
    const heat = w.heat.points;
    await getIn(vice, w, slot);
    assert.equal(w.heat.points, heat + K.LIMO_HEAT, 'a crime of 10');
    assert.deepEqual(w.pickups.said.slice(-1), ['limo']);
    assert.match(await message(vice), /^NICE LIMO\. NOW THE CHOP SHOP, BEFORE HE NOTICES\./);
    assert.deepEqual([mark.col, mark.row, mark.kind], [...K.CHOP, K.KIND_X], 'the X at the chop shop');
    assert.equal(w.pickups.job.inLimo, 1);
  }));

test('EXECUTIVE TRANSPORT: the chop shop reached on foot is nothing; at the wheel of the limo, the player steps out, the limo is gone and the job pays $4000', () =>
  run(async (vice, w) => {
    const before = await money(vice), slot = await startLimo(vice, w);
    await getIn(vice, w, slot);
    // Out again on a street, and to the X on foot: nothing; the limo kept where it was left.
    await putCar(vice, L, w, 784, 870);
    await hold(vice, w, 0, 3, 'on a street');
    await pass(vice, L, w, JOY.FIRE, 'fire: out');
    await pass(vice, L, w, 0, 'let go');
    assert.equal(w.player.on, 1, 'out');
    assert.equal(w.pickups.job.limo, w.traffic.mine, 'the limo kept');
    const [x, y] = middle(K.DROP, w);
    await putOnFoot(vice, L, w, x, y, 6);
    await hold(vice, w, 0, 6, 'on the X, on foot');
    assert.equal(w.pickups.job.on, 1, 'not done');
    assert.equal(w.pickups.items[K.DROP].kind, K.KIND_X);
    // Back in it, and put at the X.
    const heat = w.heat.points;
    await getIn(vice, w, w.pickups.job.limo);
    assert.ok(w.heat.points <= heat, 'the crime only the first time');
    await putCar(vice, L, w, x, y);
    for (let n = 1; n <= 6 && w.pickups.job.on; n++) await pass(vice, L, w, 0, `at the chop shop, ${n} frames`);
    assert.equal(w.pickups.said.at(-1), 'done');
    assert.equal(w.player.on, 1, 'stepped out');
    assert.ok(w.traffic.cars.every((c) => !c.on), 'the limo gone');
    assert.equal(w.traffic.mine, 0xff);
    assert.equal(await money(vice), before + 4000, 'paid $4000');
    assert.match(await message(vice), /^JOB DONE\. \+\$4000 \(UNDECLARED\)/);
    assert.equal(w.pickups.job.next, 3, 'CONSULTING FEE next');
    await hold(vice, w, 0, 2, 'done');
  }));

test('EXECUTIVE TRANSPORT: the limo driven into the canal botches the job, and it is a submarine', () =>
  run(async (vice, w) => {
    await startLimo(vice, w);
    await getIn(vice, w, w.pickups.job.limo);
    await putCar(vice, L, w, 784, 870); // (west of The Moat, facing east: water.test.mjs)
    await hold(vice, w, 0, 3, 'by the canal');
    for (let n = 1; n <= 150 && w.pickups.job.on; n++) await pass(vice, L, w, JOY.UP, `driving in, ${n} frames`);
    assert.equal(w.player.on, 1, 'swimming');
    assert.equal(w.pickups.said.at(-1), 'submarine');
    assert.match(await message(vice), /^JOB BOTCHED\. THE LIMO IS NOW A SUBMARINE\./);
    for (let j = 0; j < 5; j++) assert.equal(w.pickups.items[K.J_FIRST + j].kind, K.KIND_J, `J ${j} back`);
    assert.equal(w.pickups.job.next, 2, 'the same job next');
    await hold(vice, w, 0, 2, 'botched');
  }));

// The clock counts in decimal once a second, with the interrupts on, and the 6510 leaves that on for them.
test('an interrupt in the middle of a sum in decimal still counts in binary: every sprite is shown, in the same frame', () =>
  run(async (vice, w) => {
    await putOnFoot(vice, L, w, 200, 24, 0);
    // More than seven beside the player, so that the multiplexer's interrupt has some to show.
    for (let i = 0; i < 4; i++) await putPerson(vice, L, w.people, i, { x: 150 + 30 * i, y: 8, way: 1, spd: 0, col: 3, wait: 255 });
    for (let i = 0; i < 4; i++) await putTrafficCar(vice, L, w, i, { x: 90 + 60 * i, y: 72 + 8 * i, dir: 0, cruise: 0, wreck: 1 });
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `all there, ${i} frames`);
    await vice.runTo(L['sprites.mux']);
    const DECIMAL = 8, LINE = 0xa8; // line $a8 + 2 in decimal is $10
    const [at] = await vice.read(L['sprites.at']);
    // Three of the list's, all free by the time it looks: they are to be shown at once, one after the other.
    await vice.write(L['sprites.b_free'] + at, [LINE, LINE + 1, LINE + 1]);
    await vice.write(L['sprites.b_hw'] + at, [1, 2, 3]);
    await vice.write(L['sprites.cur_end'], [at + 3]);
    await vice.setRegister('FL', (await vice.registers()).FL | DECIMAL);
    await vice.runTo(L['sprites.return']);
    const [lo, hi] = await vice.read(0xfffe, 2);
    assert.equal(lo | (hi << 8), L['frame.split'], 'all shown: the split is next');
    // And the bottom interrupt, with the sums of the next frame's sprites in it.
    await vice.runTo(L['frame.bottom']);
    await vice.setRegister('FL', (await vice.registers()).FL | DECIMAL);
    await vice.runTo(L['sprites.show_frame']);
    assert.equal((await vice.registers()).FL & DECIMAL, 0, 'the bottom interrupt counts in binary');
  }));
