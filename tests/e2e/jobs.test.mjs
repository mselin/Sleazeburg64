// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the jobs (src/jobs.asm), so far the deliveries and SKATE OR DIE: the real program in VICE, held frame by
// frame to the model (pickups-model.mjs, whose slots after the pickups are the J's and the X), with what the
// panel's second row says, what the message says, and the money.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOY } from './vice.mjs';
import { ARROW_SPRITE, SIGN_SPRITE, assemble, readPanel, screenText, withProgram } from './game.mjs';
import { World, assertPicture, pass, putOnFoot } from './play.mjs';
import { K } from './pickups-model.mjs';
import { P, putPerson } from './people-model.mjs';
import { putHeat } from './heat-model.mjs';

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
const bcd = (b) => (b >> 4) * 10 + (b & 15);
const money = async (vice) => {
  const m = await vice.read(L['status.money'], 3);
  return bcd(m[0]) + 100 * bcd(m[1]) + 10000 * bcd(m[2]);
};
const row2 = async (vice) => (await readPanel(vice))[1];
const message = async (vice) => screenText(await vice.read(L.msg_buf, 64));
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
    await putNext(vice, w, 2);
    await startJob(vice, w, 'the third');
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
    assert.equal(w.pickups.job.next, 2, 'CONSULTING FEE next');
    assert.equal(w.pickups.job.odds, K.RIDER_ODDS, 'the skaters as few as ever');
    for (let j = 0; j < 5; j++) assert.equal(w.pickups.items[K.J_FIRST + j].kind, K.KIND_J, `J ${j} back`);
    assert.equal(await row2(vice), 'NO JOB. FOLLOW THE ARROW TO A "J".');
  }));
