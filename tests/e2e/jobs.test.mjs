// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the jobs (src/jobs.asm): the deliveries, SKATE OR DIE and GNARLY AUDIT, EXECUTIVE TRANSPORT and
// ASSET RELOCATION, PARKING DISPUTE, GOING VIRAL, and THE CULT OF 6-7.
//
// The real program runs in VICE, held frame by frame to the model (pickups-model.mjs, whose slots after the pickups
// are the J's and the X), with what the panel's second row says, what the message says, and the money.
//
// The deliveries come first, with what every job has: a J starts it, the panel's second row counts it down, it is
// paid or botched, and the J's come back. SKATE OR DIE has no X but skaters to kill, and EXECUTIVE TRANSPORT a limo to
// steal first; the later job of each kind is held only to what differs. PARKING DISPUTE counts cars that blow up, and GOING VIRAL
// seconds with heat. THE CULT OF 6-7 has a place to find, which nothing points to.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOY } from './vice.mjs';
import { ARROW_SPRITE, SIGN_SPRITE, assemble, readPanel, screenText, withProgram } from './game.mjs';
import {
  World, assertPicture, missed, pass, putCar, putHealth, putOnFoot, putTrafficCar, putTrafficHealth, withKnife,
} from './play.mjs';
import { DAMAGE } from './damage-model.mjs';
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

/** `secs` seconds (in decimal, as BCD) left of the job, in the program and the model. */
async function putTime(vice, w, secs) {
  await vice.write(K.JOB_VARS + 3 * 64, [0]);
  await vice.write(K.JOB_VARS + 4 * 64, [secs]);
  Object.assign(w.pickups.job, { mins: 0, secs });
}

/** The job's last seconds run out, eleven at most: botched. */
async function runOut(vice, w) {
  for (let i = 1; i <= 11 * 50 && w.pickups.job.on; i++) await pass(vice, L, w, 0, `running out, ${i} frames`);
  assert.equal(w.pickups.said.at(-1), 'botched');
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

test('the X reached in time pays the job, says so, and the J\'s come back with the next job', () =>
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
    // Past it, consulting, $2500.
    await putNext(vice, w, 5);
    await startJob(vice, w, 'the sixth');
    assert.match(await message(vice), /^BRING THE ENVELOPE TO THE DROP\./);
    await hold(vice, w, 0, 2, 'started');
    assert.equal(await row2(vice), 'CONSULTING FEE                     1:00');
    await reach(vice, w, K.DROP, 'its X');
    assert.equal(await money(vice), before + 1500 + 2500, 'paid $2500');
    assert.deepEqual(w.pickups.paid, [0x1500, 0x2500]);
  }));

test('a job whose pay brings the money to $25000 wins the game', () =>
  run(async (vice, w) => {
    await vice.write(L['status.money'], [0x50, 0x35, 0x02]); // ($1450 short)
    await startJob(vice, w);
    await hold(vice, w, 0, 30, 'on the way');
    await reach(vice, w, K.DROP, 'at the X');
    w.money = await money(vice); // (the model's is only what a test puts in it)
    assert.equal(w.money, 25050, 'paid');
    await hold(vice, w, 0, 3, 'the end');
    assert.equal(w.downKind, 'won', 'pass holds the program to it');
    assert.equal((await readPanel(vice))[0].slice(0, 7), '$025050');
  }));

test('out of time, the job is botched: the J\'s come back, the same job next; the time goes red under 15 seconds', () =>
  run(async (vice, w) => {
    await startJob(vice, w);
    const [x, y] = middle(K.J_FIRST, w);
    await putOnFoot(vice, L, w, x, y + 40, 6); // (off the J: there, a J that comes back is reached again)
    await putTime(vice, w, 0x10);
    await hold(vice, w, 0, 60, 'running out');
    const ink = await vice.read(0xd800 + 21 * 40 + 40 + 35, 4);
    const [half] = await vice.read(K.JOB_VARS + 6 * 64, 1);
    assert.deepEqual([...ink].map((c) => c & 15), Array(4).fill(half ? 2 : 7), 'red every other half second');
    await runOut(vice, w);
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

// ---------- SKATE OR DIE and GNARLY AUDIT ----------

/** The job started just now says `words`, and then the panel's second row `row`. */
async function assertSaid(vice, w, words, row) {
  assert.ok((await message(vice)).startsWith(words), words);
  await hold(vice, w, 0, 2, 'started');
  assert.equal(await row2(vice), row);
}

/** `goal` skaters stabbed, each counted on the row that starts with `title`; the job is on until the last. */
async function stabSkaters(vice, w, goal, title) {
  for (let n = 1; n <= goal; n++) {
    assert.equal(w.pickups.job.on, 1, 'not done yet');
    await stabOne(vice, w, P.SKATER, `skater ${n}`);
    if (n < goal) assert.ok((await row2(vice)).startsWith(`${title.padEnd(K.COUNT_AT)}${n}/${goal} `), `${n} counted`);
  }
}

/**
 * The jobs with no marker, by number: the odds of a rider among the passers-by who come while it runs (half with a kill
 * job), what is said as it starts, and the panel's second row then.
 */
const UNMARKED = {
  1: [K.KILL_ODDS, 'FLATTEN 3 SKATER DUDES. THE PAVEMENT THANKS YOU.', 'SKATE OR DIE        0/3            1:50'],
  3: [K.RIDER_ODDS, 'BLOW UP 3 CARS. THE INSURANCE LOBBY SENDS REGARDS.', 'PARKING DISPUTE     0/3            2:10'],
  6: [K.RIDER_ODDS, 'A STREAMER WANTS CONTENT: HOLD HEAT 2+ FOR 30 SECONDS.', 'GOING VIRAL          0/30S         2:40'],
  7: [K.KILL_ODDS, '5 MORE SKATER DUDES. THEY RESPAWN FASTER THAN POTHOLES.', 'GNARLY AUDIT        0/5            2:20'],
};
/** Job n of them started at the first J. */
async function startUnmarked(vice, w, n) {
  const [odds, words, row] = UNMARKED[n];
  await putNext(vice, w, n);
  await startJob(vice, w);
  assert.equal(w.pickups.items[K.DROP].kind, K.AWAY, 'no X');
  assert.equal(w.pickups.job.odds, odds, 'how many of the passers-by who come are skaters');
  await assertSaid(vice, w, words, row);
}

/** The job done just now: the money is `dollars`, job `next` is next, and all is as with no job. */
async function assertDone(vice, w, dollars, next) {
  assert.equal(w.pickups.said.at(-1), 'done');
  assert.equal(await money(vice), dollars, 'paid');
  assert.equal(w.pickups.job.next, next, 'the next job');
  assert.equal(w.pickups.job.odds, K.RIDER_ODDS, 'the skaters as few as ever');
  for (let j = 0; j < 5; j++) assert.equal(w.pickups.items[K.J_FIRST + j].kind, K.KIND_J, `J ${j} back`);
  assert.equal(await row2(vice), 'NO JOB. FOLLOW THE ARROW TO A "J".');
}

/** Someone in `col` put in front of them, and stabbed. */
async function stabOne(vice, w, col, what) {
  const p = await putPerson(vice, L, w.people, 3, { x: 40, y: 150 - P.STAB_REACH, way: 1, spd: 0, col, wait: 255 });
  await pass(vice, L, w, JOY.FIRE, what);
  assert.equal(p.down, P.DOWN_TIME - 1, `${what}: killed`);
  await pass(vice, L, w, 0, `${what}: let go`);
  await hold(vice, w, 0, P.STAB_WAIT, `${what}: ready again`);
}

test('SKATE OR DIE: no X and no arrow, half the passers-by who come are skaters, each skater the player kills counts on row 2, and the third pays $2000', () =>
  run(async (vice, w) => {
    await startUnmarked(vice, w, 1);
    for (let j = 0; j < 5; j++) assert.equal(w.pickups.items[K.J_FIRST + j].kind, K.AWAY, `J ${j} gone`);
    assert.equal(w.pickups.said.at(-1), 'job');
    await hold(vice, w, 0, 18, 'a round');
    assert.equal(w.pickups.arrow, null, 'no arrow');
    assert.ok(!w.list.some((s) => s.pointer === ARROW_SPRITE));
    // Someone else stabbed is not counted, a skater is.
    await withKnife(vice, L, w);
    await stabOne(vice, w, 3, 'a passer-by');
    assert.equal(await row2(vice), 'SKATE OR DIE        0/3            1:49', 'not counted');
    const before = await money(vice); // (after what the passer-by may have dropped)
    await stabSkaters(vice, w, 3, 'SKATE OR DIE');
    assert.match(await message(vice), /^JOB DONE\. \+\$2000 \(UNDECLARED\)/);
    await assertDone(vice, w, before + 2000, 2);
  }));

test('GNARLY AUDIT: five skaters, 2:20, $3500', () =>
  run(async (vice, w) => {
    await startUnmarked(vice, w, 7);
    await withKnife(vice, L, w);
    const before = await money(vice);
    await stabSkaters(vice, w, 5, 'GNARLY AUDIT');
    await assertDone(vice, w, before + 3500, 8);
  }));

// ---------- PARKING DISPUTE ----------

const WRECK_JOB = 3;
/** On the pavement down the west side of the first block, and the street north of it. */
const WATCHING = { x: 40, y: 150 };
/** Car i standing at x, y, about to blow up; `more` as putTrafficCar's. */
const burning = (vice, w, i, x, y, more = {}) =>
  putTrafficCar(vice, L, w, i, { x, y, dir: 0, cruise: 0, wreck: 1, hp: DAMAGE.WHOLE + 3, ...more });
/** Until car c has blown up, and row 2 shown again. */
async function blownUp(vice, w, c, what) {
  for (let i = 1; i <= DAMAGE.BURNS + 10 && c.hp; i++) await pass(vice, L, w, 0, `${what}, ${i} frames`);
  assert.equal(c.hp, 0, `${what}: blown up`);
}
/** What row 2 has counted: "n/3". */
const counted = async (vice) => (await row2(vice)).slice(K.COUNT_AT, K.COUNT_AT + 3);

test('PARKING DISPUTE: no X and no arrow; any car that blows up counts, one set off by another and a police car too, and the third pays $3000; a skater does not count', () =>
  run(async (vice, w) => {
    await startUnmarked(vice, w, WRECK_JOB);
    await hold(vice, w, 0, 18, 'a round');
    assert.equal(w.pickups.arrow, null, 'no arrow');
    await withKnife(vice, L, w);
    await stabOne(vice, w, P.SKATER, 'a skater');
    assert.equal(await counted(vice), '0/3', 'a skater is not a car');
    const { x, y } = WATCHING, before = await money(vice);
    await putOnFoot(vice, L, w, x, y, 6);
    await blownUp(vice, w, await burning(vice, w, 0, x, y - 70), 'a car');
    assert.equal(await counted(vice), '1/3');
    const next = await burning(vice, w, 2, x + 95, y, { hp: 30 });
    const cop = await burning(vice, w, 1, x + 70, y);
    cop.cop = 1;
    await vice.write(L['police.cop'] + 1, [1]);
    await blownUp(vice, w, cop, 'a police car');
    assert.equal(await counted(vice), '2/3');
    assert.ok(next.hp > DAMAGE.WHOLE, 'the car beside it on fire in turn');
    const late = await missed(vice, L);
    await blownUp(vice, w, next, 'the car beside it');
    assert.match(await message(vice), /^JOB DONE\. \+\$3000 \(UNDECLARED\)/);
    await hold(vice, w, 0, 2, 'done');
    assert.equal(await missed(vice, L) - late, 0, 'no frame was late');
    await assertDone(vice, w, before + 3000, WRECK_JOB + 1);
  }));

test('PARKING DISPUTE: the player\'s own car counts if they are out of it; at the wheel they are wasted, and the job is lost even if it was the third', () =>
  run(async (vice, w) => {
    await startUnmarked(vice, w, WRECK_JOB);
    const { x, y } = WATCHING, before = await money(vice);
    const atTheWheel = async (hp) => {
      await putTrafficCar(vice, L, w, 0, { x: 200, y: 24, dir: 0, cruise: 0, wreck: 1 });
      await getIn(vice, w, 0);
      await putHealth(vice, L, w, hp);
    };
    await atTheWheel(DAMAGE.WHOLE + DAMAGE.BURNS);
    await pass(vice, L, w, JOY.FIRE, 'out');
    await pass(vice, L, w, 0, 'let go');
    const own = w.traffic.cars[w.traffic.mine];
    await putOnFoot(vice, L, w, x, y, 6);
    await blownUp(vice, w, own, 'their own');
    assert.equal(await counted(vice), '1/3');
    await blownUp(vice, w, await burning(vice, w, 1, x + 70, y), 'another');
    assert.equal(await counted(vice), '2/3');
    await atTheWheel(DAMAGE.WHOLE + 3);
    for (let i = 1; i <= 10 && !w.paused; i++) await pass(vice, L, w, 0, `at the wheel, ${i} frames`);
    assert.ok(w.paused, 'wasted');
    assert.deepEqual([w.pickups.job.on, w.pickups.job.next], [0, WRECK_JOB], 'no job, the same one next');
    assert.deepEqual(w.pickups.paid, [], 'nothing paid');
    assert.ok(await money(vice) <= before, 'nor in the program');
    assert.equal(await row2(vice), 'NO JOB. FOLLOW THE ARROW TO A "J".');
  }));

test('a car that blows up counts on no other job, and with none', () =>
  run(async (vice, w) => {
    const { x, y } = WATCHING;
    const wreck = async (what) => {
      await putOnFoot(vice, L, w, x, y, 6);
      await blownUp(vice, w, await burning(vice, w, 0, x, y - 70), what);
    };
    await putNext(vice, w, WRECK_JOB);
    await wreck('with no job');
    assert.equal(await row2(vice), 'NO JOB. FOLLOW THE ARROW TO A "J".');
    await startUnmarked(vice, w, 1);
    await wreck('on SKATE OR DIE');
    assert.equal(await counted(vice), '0/3');
  }));

// ---------- GOING VIRAL ----------

test('GOING VIRAL: no X and no arrow; each second with heat 2 or more counts, below it none does, and the thirtieth pays $3500', () =>
  run(async (vice, w) => {
    await startUnmarked(vice, w, 6);
    const before = await money(vice), [x, y] = middle(K.J_FIRST, w);
    await putOnFoot(vice, L, w, x, y + 40, 6); // (off the J: there, a J that comes back is reached again)
    // A heat, set again each time so that it has not cooled by then, for how long, and what the row says after it.
    // Below 2 the count waits.
    const stretches = [[0, 2, ' 0', '2:38'], [1, 2, ' 0', '2:36'], [2, 2, ' 2', '2:34'], [0, 2, ' 2', '2:32'],
      [3, 8, '10', '2:24'], [3, 8, '18', '2:16'], [3, 8, '26', '2:08'], [3, 3, '29', '2:05']];
    const wanted = async (level, seconds) => {
      await putHeat(vice, L, w.heat, { level, points: [0, 16, 50, 120][level] });
      await hold(vice, w, 0, 50 * seconds, `heat ${level}, ${seconds} seconds`);
    };
    for (const [level, seconds, count, time] of stretches) {
      await wanted(level, seconds);
      assert.equal(await row2(vice), `GOING VIRAL         ${count}/30S         ${time}`);
      assert.equal(w.pickups.arrow, null, 'no arrow');
    }
    await wanted(3, 1);
    await assertDone(vice, w, before + 3500, 7);
  }));

// ---------- EXECUTIVE TRANSPORT and ASSET RELOCATION ----------

/** EXECUTIVE TRANSPORT, or job n, started at the first J: the limo, where it is in the traffic's tables. */
async function startLimo(vice, w, n = 2) {
  await putNext(vice, w, n);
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
    assert.equal(w.pickups.job.next, 3, 'PARKING DISPUTE next');
    await hold(vice, w, 0, 2, 'done');
  }));

test('ASSET RELOCATION: another limo, 2:30, $4500; the last job, and the first pays half as much again after it', () =>
  run(async (vice, w) => {
    const before = await money(vice), slot = await startLimo(vice, w, 8);
    await assertSaid(vice, w, 'THE MAYOR BOUGHT A NEW LIMO. YOU KNOW WHAT TO DO.', 'ASSET RELOCATION                   2:30');
    assert.equal(w.pickups.items[K.DROP].kind, K.KIND_LIMO, 'the !');
    await getIn(vice, w, slot);
    assert.match(await message(vice), /^NICE LIMO\./);
    await putCar(vice, L, w, ...middle(K.DROP, w));
    for (let n = 1; n <= 6 && w.pickups.job.on; n++) await pass(vice, L, w, 0, `at the chop shop, ${n} frames`);
    assert.equal(await money(vice), before + 4500, 'paid $4500');
    assert.deepEqual([w.pickups.job.next, w.pickups.job.lap], [0, 1], 'a lap done, PIZZA? SURE. next');
    await startJob(vice, w, 'a lap on');
    await reach(vice, w, K.DROP, 'its X');
    assert.equal(await money(vice), before + 4500 + 2250, 'paid $1500 and half of it');
    assert.match(await message(vice), /^JOB DONE\. \+\$2250/);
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

// ---------- THE CULT OF 6-7 ----------

const CULT_JOB = 4;
const [CULT_X, CULT_Y] = K.CULT.map((v) => v * 16 + 8);
const members = (w) => w.people.people.filter((p) => p.on && p.spd === P.CULTIST);

/** The job done: the welcome, with `pay` in it, the money and the next job. */
async function assertWelcome(vice, w, before, pay) {
  await assertDone(vice, w, before + pay, CULT_JOB + 1);
  assert.ok((await message(vice)).startsWith(`6+7 = 13. +$${pay}. THE CULT OF 6-7 WELCOMES YOU.`));
}

test('THE CULT OF 6-7: no arrow, the crossing the player is at on row 2; its members come out of sight and stand still, and walking up to them pays $6700', () =>
  run(async (vice, w) => {
    const before = await money(vice);
    await putNext(vice, w, CULT_JOB);
    await startJob(vice, w);
    await assertSaid(vice, w, 'FIND THE NUMEROLOGY CULT. NO ARROW: AVENUE 6 CROSSES STREET 7.', 'THE CULT OF 6-7     4-3            2:47');
    await hold(vice, w, 0, 18, 'a round');
    assert.equal(w.pickups.arrow, null, 'no arrow');
    assert.equal(members(w).length, 0, 'nobody yet, from so far off');
    // At the crossing itself: the crossings' middles are 192 pixels apart, from 16, and counted from 1.
    await putOnFoot(vice, L, w, 5 * 192 + 16, 6 * 192 + 16, 0);
    await hold(vice, w, 0, 30, 'at the crossing');
    assert.match(await row2(vice), /^THE CULT OF 6-7     6-7 /);
    // Not in sight yet, and near enough.
    await putOnFoot(vice, L, w, CULT_X - 300, CULT_Y, 0);
    await hold(vice, w, 0, 30, 'out of sight');
    const ring = members(w);
    assert.deepEqual(ring.map((p) => [p.px - CULT_X, p.py - CULT_Y, p.way, p.col]),
      [[16, 0, 2, 4], [0, 16, 3, 4], [-16, 0, 0, 4], [0, -16, 1, 4]], 'round the middle, facing in, in purple');
    // In sight: they stay, and the sign in the middle says 6 and 7 by turns.
    await putOnFoot(vice, L, w, CULT_X - 100, CULT_Y, 0);
    const signs = new Set();
    for (let i = 1; i <= 60; i++) {
      await pass(vice, L, w, 0, `in sight, ${i} frames`);
      const sign = w.list.find((s) => s.pointer === K.MARKER);
      if (sign) signs.add(Buffer.from(sign.bitmap).toString('hex'));
    }
    assert.equal(signs.size, 2, 'a 6 and a 7');
    assert.deepEqual(members(w), ring, 'nothing moves them');
    await assertPicture(vice, L, w, 'the meeting');
    await pass(vice, L, w, 0, 'after the picture');
    for (let i = 1; i <= 120 && w.pickups.job.on; i++) await pass(vice, L, w, JOY.RIGHT, `walking up, ${i} frames`);
    const left = CULT_X - w.player.px;
    assert.ok(left <= K.CULT_REACH && left > K.CULT_REACH - 4, `found from ${left} pixels`);
    await pass(vice, L, w, 0, 'found');
    await assertWelcome(vice, w, before, 6700);
    assert.ok(ring.every((p) => p.on && p.spd === P.BREAK_UP.spd && p.flee > 0), 'the meeting breaks up, running');
    const were = ring.map((p) => [p.px, p.py].join());
    await hold(vice, w, 0, 100, 'off');
    assert.ok(ring.every((p, i) => [p.px, p.py].join() !== were[i]), 'gone from their places');
  }));

test('THE CULT OF 6-7 in a car, a lap on: half as much again, but never more than $9999', () =>
  run(async (vice, w) => {
    const before = await money(vice);
    await putNext(vice, w, CULT_JOB);
    await vice.write(K.JOB_VARS + 2 * 64, [1]);
    w.pickups.job.lap = 1;
    await putCar(vice, L, w, ...middle(K.J_FIRST, w));
    for (let i = 1; i <= 6 && !w.pickups.job.on; i++) await pass(vice, L, w, 0, `at a J, ${i} frames`);
    await putCar(vice, L, w, CULT_X + 112, CULT_Y + 300); // (the avenue east of the car park)
    await hold(vice, w, 0, 30, 'out of sight');
    assert.equal(members(w).length, 4, 'they meet');
    await putCar(vice, L, w, CULT_X + 112, CULT_Y, 0x8000);
    for (let i = 1; i <= 200 && w.pickups.job.on; i++) await pass(vice, L, w, JOY.UP, `driving up, ${i} frames`);
    assert.equal(w.player.on, 0, 'still at the wheel');
    await pass(vice, L, w, 0, 'found');
    await assertWelcome(vice, w, before, 9999);
  }));

test('THE CULT OF 6-7: a member takes the place of a passer-by out of sight, not of one in sight nor of an officer; one punched gets up where they stood; out of time they go', () =>
  run(async (vice, w) => {
    await putNext(vice, w, CULT_JOB);
    await startJob(vice, w);
    await putOnFoot(vice, L, w, CULT_X - 300, CULT_Y, 0);
    const put = (i, west, more) =>
      putPerson(vice, L, w.people, i, { x: CULT_X - 300 - west, y: CULT_Y, spd: 90, wait: 200, ...more });
    await put(0, 60); // (in sight)
    await put(1, 250); // (not)
    await put(2, 250, { officer: 1 });
    await hold(vice, w, 0, 30, 'out of sight');
    assert.deepEqual(w.people.people.map((p) => p.spd === P.CULTIST), [false, true, false, true]);
    const p = w.people.people[1], at = [p.x, p.y];
    await vice.write(L['people.down'] + 1, [3]); // (as a punch leaves them, nearly up)
    await vice.write(L['people.ko'] + 1, [1]);
    Object.assign(p, { down: 3, ko: 1 });
    await hold(vice, w, 0, 20, 'up again');
    assert.deepEqual([p.down, p.spd, p.x, p.y], [0, P.CULTIST, ...at], 'back at the meeting');
    await putTime(vice, w, 1);
    await runOut(vice, w);
    assert.equal(w.pickups.job.next, CULT_JOB, 'the same job next');
    assert.equal(members(w).length, 0, 'the meeting broken up');
  }));

// The clock counts in decimal once a second, with the interrupts on, and the 6510 leaves that on for them.
test('an interrupt in the middle of a sum in decimal counts in binary: the multiplexer shows every sprite due', () =>
  run(async (vice) => {
    const DECIMAL = 8;
    const decimal = async () => vice.setRegister('FL', (await vice.registers()).FL | DECIMAL);
    // The split's interrupt made the multiplexer's, on line 213, with three sprites due above it. In decimal, $d5 + 2
    // is $37: above the next one's line, so it would be left for an interrupt on a line that has gone.
    await vice.runTo(L['frame.split']);
    await vice.write(L['sprites.at'], [0]);
    await vice.write(L['sprites.b_free'], [168, 169, 170]);
    await vice.write(L['sprites.b_hw'], [1, 2, 3]);
    await vice.write(L['sprites.cur_end'], [3]);
    await decimal();
    await vice.setRegister('PC', L['sprites.mux']);
    await vice.runTo(L['sprites.return']);
    assert.equal((await vice.registers()).X, 3, 'all three shown');
    // And the bottom interrupt, which works out the next frame's.
    await vice.runTo(L['frame.bottom']);
    await decimal();
    await vice.runTo(L['sprites.show_frame']);
    assert.equal((await vice.registers()).FL & DECIMAL, 0, 'the bottom interrupt counts in binary');
  }));
