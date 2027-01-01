// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the police (src/police.asm) and their helicopter (src/heli.asm).
//
// With heat, police cars come, white, at most the heat's level of them, and only they; at a crossing they take the
// way to the player. Near the player the siren wails, the border flashes red and blue and the heat does not cool.
// What they do when they are there is most of this file: they box the player in, ram them, get out, arrest and
// shoot; the player goes down, busted or wasted, and pays for it; and there are ways round them, a donut, the paint
// shop, or a police car of one's own.
//
// How the program is held to that: every pass() runs a frame of it in VICE and a frame of the models, and compares
// all they have (play.mjs's World; heat-model.mjs has the heat's rules, heli-model.mjs the helicopter's). So a test
// here sets a scene, in the program and the models alike, plays it, and asserts what has to come of it. Where it
// reads the program itself, that is for something no model has, such as the panel's words or the border's colour,
// or to be sure of the program too.
//
// The parts:
//
//   The police come            cars, the siren and the border; and the build with traffic that these tests run
//   Busted                     boxed in, what it costs, and jail; and the quiet build, for most of the rest
//   Ramming                    from heat 3
//   Going down                 the banner, the pause and jail, as the tests of busted and wasted play them
//   Officers on foot           out of the car, whose lights stay on; arresting, and knocked down
//   Calls on the radio         officer down, backup, and the cars they send, heard coming
//   A stolen police car        taking one, and its switch
//   Hurt, and wasted           cars that hit the player, the hospital and its bill
//   Jail, and a new game       short of the fine; and the game's own start, which is the same
//   Officers shoot
//   Patrol cars                the police with no heat
//   The pavement
//   The paint shop
//   The helicopter             at heat 5
//
// The stage is mostly the street along the top of the city, at y 24: the player at x 200, facing east, put there
// with putOnFoot or putCar, and three passes, as the window jumps; the police further along it, facing west at them
// (dir 2). Heat that is not to cool in a test gets a long time to go (cool: 60000). Its points are counted in
// halves: 2 * 14 of them are 14 heat.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARROW_SPRITE, CAR_SPRITE, SIGN_SPRITE, arrowFrame, assemble, readPanel, screenText, withProgram } from './game.mjs';
import { LIGHT_BLUE, LIGHT_RED, LIT_SPRITES, OVER, plan } from './traffic-model.mjs';
import { BUSTED, HURT, OFFICERS, PAINT, RAM, WAKE, WAKE_CAR, World, assertPicture, missed, pass, putCar, putOnFoot, putTrafficCar } from './play.mjs';
import { P, putPerson } from './people-model.mjs';
import { DONUT, K as PICKUPS } from './pickups-model.mjs';
import { JOY } from './vice.mjs';
import { H, putHeat } from './heat-model.mjs';
import { H as HONK, putHonk } from './honk-model.mjs';

// ---------- the police come ----------
// The build with traffic, L, but without Big Honk: with heat, what comes is police cars, and nothing else.

const game = assemble('police', { defs: { HONK: 0 } });
const L = game.labels;
const RED = 2, BLUE = 6, WHITE = 1;

const run = (body) =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(L.ready);
    const w = new World({ honk: false });
    await pass(vice, L, w, 0, 'first');
    await body(vice, w);
  });
// The police cars that are chasing, and the border's colour.
const cops = (w) => w.traffic.cars.filter((c) => c.on && c.cop);
const border = async (vice) => (await vice.read(0xd020, 1))[0] & 15;

test('with heat 2, police cars come: white, no more than two, and no other traffic while there is heat', () =>
  run(async (vice, w) => {
    // On foot in the middle of a street, heat 2 that will not cool in the test (a long time to go).
    await putOnFoot(vice, L, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `put there, ${i} frames`); // (the window jumped)
    await putHeat(vice, L, w.heat, { level: 2, points: 2 * 25, cool: 60000 });
    const late = await missed(vice, L);
    let most = 0, seen = 0;
    for (let i = 1; i <= 1500 && seen < 2; i++) {
      const before = w.traffic.cars.map((c) => c.on), was = w.traffic.cars.map((c) => c.on && !c.cop);
      await pass(vice, L, w, 0, `heat 2, ${i} frames`);
      w.traffic.cars.forEach((c, k) => {
        if (!c.on || before[k]) return;
        assert.equal(c.cop, 1, `only police cars appear with heat (place ${k}, ${i} frames)`);
        assert.equal(c.col, WHITE, 'white');
        assert.equal(c.cruise, 255, 'at the fastest a traffic car goes');
        seen++;
      });
      most = Math.max(most, cops(w).length);
      w.traffic.cars.forEach((c, k) => was[k] && c.on && assert.equal(c.cop, 0, 'a car already about does not become one'));
    }
    assert.equal(seen, 2, 'two came');
    assert.ok(most <= 2, 'no more than the heat');
    assert.equal(await missed(vice, L) - late, 0, 'no frame was late');
  }));

test('police cars come to the player; near, the siren wails, the border flashes red and blue every half second, and the heat does not cool', () =>
  run(async (vice, w) => {
    await putOnFoot(vice, L, w, 200, 24, 0);
    await putHeat(vice, L, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    let i = 0;
    while (!w.traffic.around && i < 3000) await pass(vice, L, w, 0, `waiting for the police, ${++i} frames`);
    assert.equal(w.traffic.around, 1, `a police car came near (${i} frames)`);
    // Near: no cooling, however little time is left; the siren's colours, a half second each.
    await putHeat(vice, L, w.heat, { level: 1, points: 2 * 8, cool: 2 });
    const colours = [], tones = [];
    for (let k = 1; k <= 60 && w.traffic.around; k++) {
      await pass(vice, L, w, 0, `with the police near, ${k} frames`);
      colours.push(await border(vice));
      tones.push(w.traffic.tone); // (the program's, as pass() holds it to the model)
      assert.equal(w.heat.level, 1, 'the heat does not cool');
    }
    // The siren's sound: a wail every 0.7 seconds, 17 frames of the low note, 17 of the high, one of nothing.
    const wail = tones.join('');
    assert.ok(/^1+2{17}01{17}2/.test(wail), `the wail (${wail})`);
    assert.ok(colours.length >= 30, `near for a while (${colours.length} frames)`);
    assert.ok(colours.every((c) => c === RED || c === BLUE), 'red and blue');
    const runs = [];
    for (const c of colours) if (runs.length && runs[runs.length - 1].c === c) runs[runs.length - 1].n++; else runs.push({ c, n: 1 });
    for (const r of runs.slice(1, -1)) assert.equal(r.n, 25, 'half a second each');
  }));

test('with no heat, no siren, and new cars are traffic again', () =>
  run(async (vice, w) => {
    for (let i = 1; i <= 200; i++) {
      await pass(vice, L, w, 0, `no heat, ${i} frames`);
      assert.equal(await border(vice), 0, 'the border black');
    }
    assert.ok(w.traffic.cars.every((c) => !c.on || !c.cop), 'no police cars');
  }));

// ---------- busted ----------
// Boxed in by a police car, slow, for two seconds, the player goes down: on foot at the police station, out of
// pocket; or, with less than the fine, in jail. From here on most tests want nobody about but those they put
// there: the quiet build, Q, where neither traffic nor passers-by come by themselves.

const quiet = assemble('busted', { defs: { HONK: 0, SPAWN: 0 } });
const Q = quiet.labels;

// The program keeps money and ammo in binary-coded decimal.
const bcd = (n) => [n % 100, Math.floor(n / 100) % 100, Math.floor(n / 10000)].map((d) => (d / 10 << 4) | d % 10);
const unbcd = (b) => b.reduce((n, d, i) => n + ((d >> 4) * 10 + (d & 15)) * 100 ** i, 0);

/**
 * The player's car standing at the top of the city, facing east, armed, with $12345, and a police car standing `gap`
 * pixels ahead. Four officers lie knocked down out of sight, so that none gets out of the police car (there are
 * never more than four).
 */
const boxedIn = (gap, body) =>
  withProgram(quiet.prg, async (vice) => {
    await vice.runTo(Q.ready);
    const w = new World({ honk: false, traffic: { spawn: false } });
    await pass(vice, Q, w, 0, 'first');
    await putCar(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    const cop = await putTrafficCar(vice, Q, w, 0, { x: 200 + gap, y: 24, dir: 2, cruise: 0, col: WHITE });
    cop.cop = 1;
    await vice.write(Q['police.cop'], [1]);
    for (let i = 0; i < 4; i++) {
      const o = await putPerson(vice, Q, w.people, i, { x: 40 + 10 * i, y: 300, spd: P.COP_PACE, col: P.OFFICER, officer: 1 });
      Object.assign(o, { down: 255, ko: 1 });
      await vice.write(Q['people.down'] + i, [255]);
      await vice.write(Q['people.ko'] + i, [1]);
    }
    await putHeat(vice, Q, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    w.money = 12345;
    await vice.write(Q['status.money'], bcd(w.money));
    await vice.write(Q['status.ammo'], bcd(7).slice(0, 1)); // (one byte: what follows is the knife)
    await vice.write(Q['status.knife'], [1]);
    Object.assign(w.pickups, { ammo: 7, knife: 1 });
    await body(vice, w, cop);
  });

test('boxed in by a police car for two seconds, the player is busted: on foot at the police station, and what it costs', () =>
  boxedIn(20, async (vice, w) => {
    const late = await missed(vice, Q);
    for (let i = 1; i < BUSTED.AFTER; i++) {
      await pass(vice, Q, w, 0, `boxed in, ${i} frames`);
      assert.equal(w.player.on, 0, 'still in the car');
      assert.equal((await vice.read(Q['police.boxed_for'], 1))[0], i, 'counted');
    }
    assert.equal(await missed(vice, Q) - late, 0, 'no frame was late before');
    await pass(vice, Q, w, 0, 'busted');
    await bannerAndPause(vice, w, 'BUSTED', 'BOXED IN. LIKE YOUR CAREER PROSPECTS.');
    // (The pass the pause ends in draws the screen at the station afresh, as when the tests put the window
    // somewhere, and is late.)
    const after = await missed(vice, Q);
    const [x, y] = BUSTED.STATION;
    assert.equal(w.player.on, 1, 'out of the car');
    assert.deepEqual([w.player.x >> 8, w.player.y >> 8], [x, y], 'at the police station');
    assert.ok(w.traffic.cars.every((c) => !c.cop), 'the police car gone');
    assert.ok(w.traffic.cars.some((c) => c.on && c.wreck), 'the car left where it was');
    assert.deepEqual(w.heat.state.level, 0, 'no heat');
    assert.equal(unbcd([...(await vice.read(Q['status.money'], 3))]), 12345 - 100, 'the fine at heat 1, $100');
    assert.equal((await vice.read(Q['status.ammo'], 1))[0], 0, 'no ammo');
    assert.equal((await vice.read(Q['status.knife'], 1))[0], 0, 'no knife');
    assert.equal(await border(vice), 0, 'no siren');
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `at the station, ${i} frames`);
    await assertPicture(vice, Q, w, 'at the police station');
    assert.ok((await readPanel(vice)).includes('BUSTED. YOUR WEAPONS ARE NOW EVIDENCE'), 'and the panel says so');
    assert.equal(await missed(vice, Q) - after, 0, 'no frame was late after it');
  }));

test('busted with a job, the job is lost: the J\'s back, the X gone, the same job next, with no message of its own (jobs.lost)', () =>
  boxedIn(20, async (vice, w) => {
    // A job under way, in the program and the model: the second job, its X a way off, 50 seconds left.
    const job = { on: 1, next: 1, lap: 0, mins: 0, secs: 0x50, ticks: 25, half: 0 };
    Object.assign(w.pickups.job, job);
    for (const [k, name] of ['on', 'next', 'lap', 'mins', 'secs', 'ticks', 'half'].entries()) await vice.write(PICKUPS.JOB_VARS + k * 64, [job[name]]);
    for (let j = 0; j < 5; j++) {
      w.pickups.items[PICKUPS.J_FIRST + j].kind = PICKUPS.AWAY;
      await vice.write(Q['pickups.kind'] + PICKUPS.J_FIRST + j, [PICKUPS.AWAY]);
    }
    Object.assign(w.pickups.items[PICKUPS.DROP], { col: 60, row: 60, kind: PICKUPS.KIND_X });
    for (const [name, v] of [['col', 60], ['row', 60], ['kind', PICKUPS.KIND_X]]) await vice.write(Q[`pickups.${name}`] + PICKUPS.DROP, [v]);
    let i = 0;
    while (!w.paused && i < BUSTED.AFTER + 10) await pass(vice, Q, w, 0, `boxed in, ${++i} frames`);
    assert.equal(w.downKind, 'busted');
    assert.deepEqual([w.pickups.job.on, w.pickups.job.next], [0, 1], 'no job, the same one next');
    assert.equal(w.pickups.items[PICKUPS.DROP].kind, PICKUPS.AWAY, 'the X gone');
    for (let j = 0; j < 5; j++) assert.equal(w.pickups.items[PICKUPS.J_FIRST + j].kind, PICKUPS.KIND_J, `J ${j} back`);
    assert.deepEqual(w.pickups.said, [], 'nothing said of the job');
    await pass(vice, Q, w, 0, 'the pause');
    assert.equal((await readPanel(vice))[1], 'NO JOB. FOLLOW THE ARROW TO A "J".');
  }));

test('boxed in in a stolen police car with less than the fine: jail, and fire for a new game at the hospital, the car beside it no police car', () =>
  boxedIn(20, async (vice, w) => {
    w.traffic.stolen = 1;
    await vice.write(Q['police.stolen'], [1]);
    w.money = 99;
    await vice.write(Q['status.money'], bcd(99));
    let i = 0;
    while (!w.paused && i < BUSTED.AFTER + 10) await pass(vice, Q, w, 0, `boxed in, ${++i} frames`);
    assert.equal(w.downKind, 'jail', `busted with $99, short of the fine (${i} frames)`);
    await jailTillFire(vice, w);
  }));

test('not busted: a police car too far, or driving off before two seconds', () =>
  boxedIn(BUSTED.BOXED + 1, async (vice, w, cop) => {
    for (let i = 1; i <= BUSTED.AFTER + 10; i++) await pass(vice, Q, w, 0, `a police car ${BUSTED.BOXED + 1} pixels off, ${i} frames`);
    assert.equal(w.player.on, 0, 'still in the car');
    assert.equal(w.boxed, 0, 'not boxed in');
    // Nearer, then reversing away before the two seconds are up.
    Object.assign(cop, { x: (200 + 16) << 8 });
    await vice.write(Q['traffic.pl'], [216 & 255]);
    for (let i = 1; i <= BUSTED.AFTER - 20; i++) await pass(vice, Q, w, 0, `boxed in, ${i} frames`);
    assert.equal(w.boxed, BUSTED.AFTER - 20);
    let i = 0;
    while (w.boxed && i < 60) await pass(vice, Q, w, JOY.DOWN, `reversing away, ${++i} frames`);
    assert.equal(w.boxed, 0, 'free again');
    for (let k = 1; k <= 40; k++) await pass(vice, Q, w, 0, `rolling on, ${k} frames`);
    assert.equal(w.player.on, 0, 'not busted');
  }));

// ---------- ramming ----------
// From heat 3 a chasing police car does not stop behind the player's car: it drives into it (police.shove).

/**
 * The player's car standing at the top of the city, facing east, and a chasing police car coming east from 30 pixels
 * behind it, at heat `level`; four officers down out of sight, as above, so none gets out.
 */
const rammed = (level, body) =>
  withProgram(quiet.prg, async (vice) => {
    await vice.runTo(Q.ready);
    const w = new World({ honk: false, traffic: { spawn: false } });
    await pass(vice, Q, w, 0, 'first');
    await putCar(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    const cop = await putTrafficCar(vice, Q, w, 0, { x: 170, y: 24, dir: 0, cruise: 255, col: WHITE });
    cop.cop = 1;
    await vice.write(Q['police.cop'], [1]);
    for (let i = 0; i < 4; i++) {
      const o = await putPerson(vice, Q, w.people, i, { x: 40 + 10 * i, y: 300, spd: P.COP_PACE, col: P.OFFICER, officer: 1 });
      Object.assign(o, { down: 255, ko: 1 });
      await vice.write(Q['people.down'] + i, [255]);
      await vice.write(Q['people.ko'] + i, [1]);
    }
    await putHeat(vice, Q, w.heat, { level, points: level * 8, cool: 60000 });
    await body(vice, w, cop);
  });

test('from heat 3 a chasing police car rams the player\'s car: it charges, knocks it on its way, stops dead and charges again; no crime', () =>
  rammed(3, async (vice, w, cop) => {
    const points = w.heat.state.points;
    let knocks = 0, before = 0;
    for (let i = 1; i <= 120; i++) {
      const sp = cop.sp, vx = w.car.vx;
      await pass(vice, Q, w, 0, `rammed, ${i} frames`);
      if (cop.sp === 0 && sp > 0) {
        knocks++;
        if (knocks === 1) {
          assert.equal(w.car.vx, RAM.KNOCK, 'the car standing still knocked east, at RAM.KNOCK');
          before = sp;
        } else assert.ok(w.car.vx > vx, `knocked on east again (${vx} to ${w.car.vx})`);
      }
    }
    assert.ok(knocks >= 2, `knocked again and again (${knocks} times)`);
    assert.ok(before > 200, `it did not slow for the player's car (${before})`);
    assert.equal(w.heat.state.points, points, 'no crime');
    assert.equal(cop.wreck, 0, 'and no wreck');
    assert.equal(w.player.on, 0, 'the player still at the wheel');
  }));

test('below heat 3 a chasing police car stops behind the player\'s car', () =>
  rammed(2, async (vice, w, cop) => {
    for (let i = 1; i <= 120; i++) await pass(vice, Q, w, 0, `heat 2, ${i} frames`);
    assert.equal(cop.sp, 0, 'it stopped');
    assert.deepEqual([w.car.x >> 8, w.car.vx], [200, 0], 'and the player\'s car was not knocked');
    assert.ok(cop.x < w.car.x, `behind it (${cop.x >> 8})`);
  }));

// ---------- going down: the banner, the pause and jail ----------
// Whatever put the player down, what follows is the same, so these two play it for the tests of busted (above) and
// of wasted (below).

/** The band's rows as text, the top six of the screen at `screen`; the first is only blank. */
const bandRows = async (vice, screen) =>
  screenText(await vice.read(screen, 6 * 40)).match(/.{40}/gs).map((row) => row.trim());

/**
 * Just gone down (busted or wasted): the banner (its title's sprites, BUSTED light blue in four, FLATLINED red in
 * six, and the reason under it, along the top of the screen shown, clear of the player), then the pause, everything still, to the pass it ends in.
 */
async function bannerAndPause(vice, w, title, reason) {
  const [n] = await vice.read(Q['police.banner_n'], 1), [colour] = await vice.read(Q['police.banner_colour'], 1);
  assert.deepEqual([n, colour], title === 'BUSTED' ? [4, 14] : [6, 2], `${title}: its sprites and colour`);
  const [front] = await vice.read(Q['video.front'], 1);
  const band = await bandRows(vice, front ? Q.SCREEN_B : Q.SCREEN_A);
  assert.deepEqual(band, ['', '', '', '', reason, ''], 'the reason under it');
  assert.equal((await vice.read(Q['police.paused'], 1))[0], BUSTED.DOWN, 'the pause begins');
  const still = JSON.stringify(w.player.state);
  let i = 0;
  while (w.paused && i < 200) {
    await pass(vice, Q, w, 0, `${title}: the pause, ${++i} frames`);
    if (w.paused) assert.equal(JSON.stringify(w.player.state), still, 'everything still');
  }
  assert.equal(i, BUSTED.DOWN, '3.2 seconds');
}

/** The band's lines when the game is over: in jail, and won. */
const JAIL = ['BUSTED AND BROKE', '', 'NO MONEY. NO BAIL. NO LAWYER.', 'THE SYSTEM WORKS. FOR SOMEBODY.'];
const WON = ['ELECTION PURCHASED', '', 'YOU ARE NOW MAYOR OF SLEAZEBURG.', 'NOTHING WILL CHANGE. CHEERS.'];

/** Just gone to jail (busted, or wasted short of the bill, with less than the fine), and on to a new game. */
const jailTillFire = (vice, w, L = Q) => overTillFire(vice, w, JAIL, 0, L);

/**
 * The game just over, with `money`: no title, the band's `lines` and fire's under them, the pause, and then still,
 * till fire: a new game, with full health, no money, no weapons and no heat,
 * as a game starts: on foot outside St. Invoice hospital, the window there, a light blue car standing beside it,
 * 40 pixels east, facing east, with no driver (mselin/Sleazeburg64#228, #225; Big Honk back where he starts:
 * play.mjs's freshCity, which pass compares).
 */
async function overTillFire(vice, w, lines, money, L = Q) {
  assert.equal((await vice.read(L['police.banner_n'], 1))[0], 0, 'no title: the band says it');
  const [front] = await vice.read(L['video.front'], 1);
  const rows = await bandRows(vice, front ? L.SCREEN_B : L.SCREEN_A);
  assert.deepEqual(rows, ['', ...lines, 'FIRE: NEW GAME']);
  assert.equal(unbcd([...(await vice.read(L['status.money'], 3))]), money, 'the money');
  const still = JSON.stringify(w.player.state);
  for (let i = 1; i <= BUSTED.DOWN + 50; i++) {
    await pass(vice, L, w, 0, `the game over, ${i} frames`);
    assert.equal(JSON.stringify(w.player.state), still, 'everything still');
  }
  assert.equal((await vice.read(L['police.paused'], 1))[0], 1, 'waiting for fire');
  await pass(vice, L, w, JOY.FIRE, 'fire: a new game');
  assert.equal(w.paused, 0);
  assert.equal((await vice.read(L['foot.on'], 1))[0], 1, 'on foot');
  assert.deepEqual([w.player.x >> 8, w.player.y >> 8], HURT.HOSPITAL, 'at the hospital (pass compares the player)');
  const [x0, x1, x2, y0, y1, y2] = await vice.read(L['car.pos_x'], 6);
  assert.deepEqual([x0, x1 | (x2 << 8), y0, y1 | (y2 << 8)], [0, WAKE_CAR.at[0], 0, WAKE_CAR.at[1]], 'the car 40 pixels east');
  assert.deepEqual([...(await vice.read(L['car.vel_x'], 6))], [0, 0, 0, 0, 0, 0], 'standing still, facing east');
  assert.equal((await vice.read(L['car.colour'], 1))[0], WAKE_CAR.colour, 'a light blue car');
  assert.deepEqual([...(await vice.read(L.cam_lo, 4))], [WAKE[0] & 0xff, WAKE[1] & 0xff, WAKE[0] >> 8, WAKE[1] >> 8], 'the window on the hospital');
  assert.equal(await hp(vice, L), 100, 'full health');
  assert.equal(unbcd([...(await vice.read(L['status.money'], 3))]), 0, 'no money');
  assert.equal((await vice.read(L['status.ammo'], 1))[0], 0, 'no ammo');
  assert.equal((await vice.read(L['status.knife'], 1))[0], 0, 'no knife');
  assert.equal(w.heat.level, 0, 'no heat');
  assert.equal(w.traffic.stolen, 0, 'not a stolen police car');
  // A fresh city, as at the start (mselin/Sleazeburg64#219): no traffic but the car, parked in the last place
  // (as the player leaves one: pass compares it), no one about, nothing dropped, and the pickups placed again
  // (as the model has them: pass compares them).
  const last = w.traffic.n - 1;
  const on = [...(await vice.read(L['traffic.on'], w.traffic.n))];
  assert.deepEqual(on.map((v, k) => (k === last ? !!v : v)), [...Array(last).fill(0), true], 'no traffic but the car');
  assert.equal((await vice.read(L['traffic.mine'], 1))[0], last, 'the car the player\'s');
  assert.deepEqual([w.traffic.cars[last].col, w.traffic.cars[last].sp, w.traffic.cars[last].cop], [WAKE_CAR.colour, 0, 0], 'light blue, standing, no police car');
  assert.deepEqual([...(await vice.read(L['people.on'], w.people.people.length))], Array(w.people.people.length).fill(0), 'no one about');
  assert.deepEqual([...(await vice.read(L['pickups.dkind'], PICKUPS.DROPS))], Array(PICKUPS.DROPS).fill(PICKUPS.AWAY), 'nothing dropped');
  // Fire, held from jail, does nothing (pass compares the player); and the first message, as a game's.
  await pass(vice, L, w, JOY.FIRE, 'the new game, fire held');
  assert.deepEqual([w.player.on, w.player.arm], [1, 0], 'still on foot, no punch');
  for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `the new game, ${i} frames`);
  assert.equal((await readPanel(vice))[2], 'YOU WAKE UP OUTSIDE ST. INVOICE HOSPITAL', 'the first message');
  await assertPicture(vice, L, w, 'the new game, at the start');
}

// ---------- officers on foot ----------
// Out of a slow police car near the player comes an officer, who walks up to them and arrests them: at the window of
// a slow car, or on foot when they reach them. The car stays behind, empty, with its lights on. (A police car's
// switch for its lights and siren is police.lit_on. Lit, its light bar, a frame of its own, is shown over the car.)

const officers = (w) => w.people.people.filter((p) => p.on && p.officer);

/** A police car standing `gap` pixels east of the player (in their car, or on foot), with heat 1. */
async function copNear(vice, w, gap, { onFoot = false, L = Q } = {}) {
  if (onFoot) await putOnFoot(vice, L, w, 200, 24, 0);
  else await putCar(vice, L, w, 200, 24, 0);
  for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `put there, ${i} frames`);
  const cop = await putTrafficCar(vice, L, w, 0, { x: 200 + gap, y: 24, dir: 2, cruise: 0, col: WHITE });
  cop.cop = 1;
  await vice.write(L['police.cop'], [1]);
  await putHeat(vice, L, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
  return cop;
}

/** Run `body` on the quiet build, freshly started, with its models. */
const quietRun = (body) =>
  withProgram(quiet.prg, async (vice) => {
    await vice.runTo(Q.ready);
    const w = new World({ honk: false, traffic: { spawn: false } });
    await pass(vice, Q, w, 0, 'first');
    await body(vice, w);
  });

test('an officer gets out of a slow police car near the player, in light blue, and the car is left empty with its lights on', () =>
  quietRun(async (vice, w) => {
    const cop = await copNear(vice, w, 30);
    await pass(vice, Q, w, 0, 'the police car stands by');
    const [o] = officers(w);
    assert.ok(o, 'an officer is out');
    assert.equal(o.col, P.OFFICER, 'light blue');
    assert.equal(o.spd, P.COP_PACE, 'at an officer\'s pace');
    assert.equal(cop.wreck, 2, 'the car is left empty (a police car its officer got out of, not a wreck)');
    assert.equal(cop.lit, 1, 'its lights stay on');
    assert.equal(w.traffic.around, 1, 'the police are around');
    for (let i = 1; i <= 20; i++) await pass(vice, Q, w, 0, `the officer comes, ${i} frames`);
    assert.equal(officers(w).length, 1, 'one officer from one car');
    // A donut under the car: the heat goes, and the siren stops at once, the police near or not.
    assert.notEqual(await border(vice), 0, 'the siren');
    Object.assign(w.pickups.items[0], { col: 200 >> 4, row: 24 >> 4, kind: DONUT });
    for (const [name, value] of [['col', 200 >> 4], ['row', 24 >> 4], ['kind', DONUT]]) await vice.write(Q[`pickups.${name}`], [value]);
    let k = 0;
    while (w.heat.level && k < 20) await pass(vice, Q, w, 0, `a donut, ${++k} frames`);
    assert.equal(w.heat.level, 0, 'the heat gone');
    assert.equal(await border(vice), 0, 'the siren stops the moment the heat goes, the police near or not');
    await assertPicture(vice, Q, w, 'an officer on foot');
  }));

test('in a frame that works out colour memory, a police car\'s own checks wait for the next: its lights, an officer getting out, the police around (#247)', () =>
  quietRun(async (vice, w) => {
    await putCar(vice, Q, w, 600, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    await putCar(vice, Q, w, 200, 24, 0); // the window elsewhere: a new screen, then a frame of colour memory
    await pass(vice, Q, w, 0, 'the new screen');
    assert.ok(w.cam.busy, 'the next frame works out colour memory');
    const cop = await putTrafficCar(vice, Q, w, 0, { x: 230, y: 24, dir: 2, cruise: 0, col: WHITE });
    cop.cop = 1;
    await vice.write(Q['police.cop'], [1]);
    await putHeat(vice, Q, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    await pass(vice, Q, w, 0, 'colour memory');
    assert.deepEqual([officers(w).length, cop.wreck, cop.lit, w.traffic.around], [0, 0, 0, 0], 'nothing yet');
    const program = async () => [(await vice.read(Q['police.lit_on'], 1))[0], (await vice.read(Q['police.around'], 1))[0]];
    assert.deepEqual(await program(), [0, 0], 'in the program too');
    await pass(vice, Q, w, 0, 'the next frame');
    assert.deepEqual([officers(w).length, cop.wreck, cop.lit, w.traffic.around], [1, 2, 1, 1], 'out, lit, around');
    assert.deepEqual(await program(), [1, 1], 'in the program too');
  }));

test('a chasing police car is lit: white, with its light bar over it, light red and light blue by turns every 8 frames; a wrecked one and one with no heat are not', () =>
  quietRun(async (vice, w) => {
    const cop = await copNear(vice, w, 152); // (not near: no siren, so the border stays black for the picture)
    const empty = await putTrafficCar(vice, Q, w, 1, { x: 120, y: 24, dir: 0, cruise: 0, col: WHITE, wreck: 1 }); // (a wreck)
    empty.cop = 1;
    await vice.write(Q['police.cop'] + 1, [1]);
    // What is listed at a car's place, in the order listed: the car, then its bar if it has one.
    const at = (c) => w.list.filter((s) => s.x === c.px - w.cam.x + 8 + 11 && s.y === c.py - w.cam.y + 34 + 10);
    const colours = [];
    let barred = 0;
    for (let i = 1; i <= 40; i++) {
      await pass(vice, Q, w, 0, `lit, ${i} frames`);
      const [s, b, ...more] = at(cop), [e, ...bar] = at(empty);
      assert.ok(s && e, 'both shown');
      assert.deepEqual([s.pointer, s.colour, more.length], [CAR_SPRITE + cop.face, WHITE, 0], 'the police car itself: plain and white');
      assert.deepEqual([e.pointer, e.colour, bar.length], [CAR_SPRITE + empty.face, WHITE, 0], 'a wrecked police car: plain and white, no bar');
      colours.push(b ? b.colour & 15 : null);
      if (!b) continue;
      barred++;
      assert.ok(LIT_SPRITES.includes(b.pointer) && b.colour & OVER, 'the bar: a frame of its own, listed to be over the car');
      const [front] = plan(w.list).filter((p) => p.x === s.x && p.y === s.y).sort((p, q) => p.hw - q.hw);
      assert.ok(LIT_SPRITES.includes(front.pointer), 'the bar in front of the car');
    }
    assert.ok(colours.every((c) => c === null || c === LIGHT_RED || c === LIGHT_BLUE), `light red and light blue (${colours})`);
    const runs = [];
    for (const c of colours) if (runs.length && runs[runs.length - 1].c === c) runs[runs.length - 1].n++; else runs.push({ c, n: 1 });
    runs.forEach((r, k) => {
      if (k > 0 && k < runs.length - 1 && r.c !== null && runs[k - 1].c !== null && runs[k + 1].c !== null) assert.equal(r.n, 8, '8 frames each');
    });
    assert.ok(barred >= 35, `with the light bar once its frame is made (${barred} of 40 frames)`);
    await assertPicture(vice, Q, w, `a lit police car, its bar ${colours[39] === LIGHT_RED ? 'light red' : 'light blue'}`);
    for (let i = 1; i <= 8; i++) await pass(vice, Q, w, 0, `lit, ${40 + i} frames`);
    await assertPicture(vice, Q, w, `a lit police car, its bar ${colours[39] === LIGHT_RED ? 'light blue' : 'light red'}`);
    // The heat gone (a donut): no bar, and traffic.show back to water.shade.
    Object.assign(w.pickups.items[0], { col: 200 >> 4, row: 24 >> 4, kind: DONUT }); // (a donut under the car)
    for (const [name, value] of [['col', 200 >> 4], ['row', 24 >> 4], ['kind', DONUT]]) await vice.write(Q[`pickups.${name}`], [value]);
    let k = 0;
    while (w.heat.level && k < 20) await pass(vice, Q, w, 0, `a donut, ${++k} frames`);
    assert.equal(w.heat.level, 0, 'the heat gone');
    await pass(vice, Q, w, 0, 'no heat');
    assert.deepEqual(at(cop).map((s) => [s.pointer, s.colour]), [[CAR_SPRITE + cop.face, WHITE]], 'not lit with no heat: plain and white, no bar');
    assert.equal(w.traffic.lit.hooked, false, 'unhooked');
    await assertPicture(vice, Q, w, 'a police car with no heat');
  }));

test('from heat 3 a patrol car is lit wherever it is; below 3 it goes off once the player is further than 150 pixels', () =>
  quietRun(async (vice, w) => {
    await putCar(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    await putHeat(vice, Q, w.heat, { level: 3, points: 3 * 8, cool: 60000 });
    const far = await putPatrol(vice, w, 0, 450);
    await pass(vice, Q, w, 0, 'heat 3');
    assert.deepEqual([far.patrol, far.cop, far.lit], [1, 0, 1], 'a patrol car 250 pixels off, lit');
    await putHeat(vice, Q, w.heat, { level: 2, points: 2 * 8, cool: 60000 });
    await pass(vice, Q, w, 0, 'heat 2');
    assert.equal(far.lit, 0, 'off: the heat below 3 and the player far');
  }));

test('a flooded police car is not lit, nor a wreck', () =>
  quietRun(async (vice, w) => {
    const cop = await copNear(vice, w, 152);
    const wet = await putTrafficCar(vice, Q, w, 1, { x: 120, y: 24, dir: 0, cruise: 0, col: WHITE, sink: 1 });
    wet.cop = 1;
    await vice.write(Q['police.cop'] + 1, [1]);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `a flooded one, ${i} frames`);
    assert.deepEqual([cop.lit, wet.lit], [1, 0], 'the chasing one lit, the flooded one not');
  }));

test('a lit police car with nobody in it, within 150 pixels: the siren wails, but the border does not flash', () =>
  quietRun(async (vice, w) => {
    await putCar(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    const left = await putTrafficCar(vice, Q, w, 0, { x: 300, y: 24, dir: 2, cruise: 0, col: WHITE, wreck: 2 });
    left.cop = 1;
    await vice.write(Q['police.cop'], [1]);
    await putHeat(vice, Q, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    const tones = [];
    for (let k = 1; k <= 40; k++) {
      await pass(vice, Q, w, 0, `a lit empty car near, ${k} frames`);
      tones.push(w.traffic.tone);
      assert.equal(w.traffic.around, 0, 'no police around');
      assert.equal(await border(vice), 0, 'the border black');
    }
    assert.equal(left.lit, 1, 'lit');
    assert.ok(/1+2{17}0?1/.test(tones.join('')), `the wail (${tones.join('')})`);
  }));

test('an officer at the window of the player\'s slow car arrests them after 0.7 seconds', () =>
  quietRun(async (vice, w) => {
    // (The officers' check runs from the stack page, copied there at start: the stack never reaches it.)
    assert.ok(Q['police.on_foot'] >= 0x100 && Q['police.on_foot'] < Q.stack_end && Q.stack_end <= 0x1c0);
    const code = await vice.read(0x100, Q.stack_end - 0x100);
    await copNear(vice, w, 30);
    w.money = 1000; // (enough for the fine: not jail)
    await vice.write(Q['status.money'], bcd(1000));
    let i = 0;
    while (!w.window && i < 300) await pass(vice, Q, w, 0, `the officer walks up, ${++i} frames`);
    assert.equal(w.window, 1, `at the window (${i} frames)`);
    for (let k = 2; k < OFFICERS.WINDOW_AFTER; k++) {
      await pass(vice, Q, w, 0, `at the window, ${k} frames`);
      assert.equal(w.player.on, 0, 'not yet');
      assert.equal(w.window, k);
    }
    await pass(vice, Q, w, 0, 'arrested');
    await bannerAndPause(vice, w, 'BUSTED', 'PLEASE STEP OUT OF THE STOLEN VEHICLE');
    assert.equal(w.player.on, 1, 'busted: out of the car');
    assert.deepEqual([w.player.x >> 8, w.player.y >> 8], BUSTED.STATION, 'at the police station');
    assert.equal(officers(w).length, 0, 'the officers gone');
    assert.equal(w.heat.level, 0);
    assert.ok((await vice.read(0x100, Q.stack_end - 0x100)).equals(code), 'the code in the stack page as it was');
  }));

test('on foot, an officer arrests the player when they reach them', () =>
  quietRun(async (vice, w) => {
    await copNear(vice, w, 30, { onFoot: true });
    w.money = 1000; // (enough for the fine: not jail)
    await vice.write(Q['status.money'], bcd(1000));
    let i = 0;
    while (w.heat.level && i < 400) await pass(vice, Q, w, 0, `the officer comes, ${++i} frames`);
    await bannerAndPause(vice, w, 'BUSTED', 'YOU HAVE THE RIGHT TO REMAIN BROKE');
    assert.equal(w.heat.level, 0, `busted (${i} frames)`);
    assert.deepEqual([w.player.x >> 8, w.player.y >> 8], BUSTED.STATION, 'at the police station');
    assert.ok(w.traffic.cars.every((c) => !c.on || !c.cop), 'the police car gone');
  }));

test('knocking an officer down is 14 heat, killing one 28; one who is down arrests nobody', () =>
  quietRun(async (vice, w) => {
    await putOnFoot(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    await putHeat(vice, Q, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    const o = await putPerson(vice, Q, w.people, 3, { x: 210, y: 24, way: 2, spd: P.COP_PACE, col: P.OFFICER, officer: 1 });
    await pass(vice, Q, w, JOY.FIRE, 'a punch');
    assert.equal(o.down, P.DOWN_TIME - 1, 'knocked down');
    assert.equal(w.heat.points, 2 * 8 + 2 * 14, '14 heat');
    for (let i = 1; i <= 60; i++) await pass(vice, Q, w, 0, `lying there, ${i} frames`);
    assert.equal(w.player.on, 1, 'not arrested');
    assert.ok(w.heat.level >= 1);
  }));

// ---------- calls on the radio ----------
// An officer killed, if another sees it, and an officer on foot near the player: both call the patrol cars in. The
// cars they send are heard from further off than others.

/**
 * On foot, a knife in hand, heat 1, a police officer just ahead, and `put` (others about), then the stab that
 * kills them: what officer down did (police.officer_down) is held to the model (play.mjs) frame by frame.
 */
async function stabOfficer(vice, w, put, heat = { level: 1, points: 2 * 8 }) {
  await putOnFoot(vice, Q, w, 200, 24, 0);
  for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
  await vice.write(Q['status.knife'], [1]);
  w.pickups.knife = 1;
  await putHeat(vice, Q, w.heat, { ...heat, cool: 60000 });
  const o = await putPerson(vice, Q, w.people, 3, { x: 210, y: 24, way: 2, spd: P.COP_PACE, col: P.OFFICER, officer: 1 });
  const others = await put();
  await pass(vice, Q, w, JOY.FIRE, 'the stab');
  assert.deepEqual([o.down, o.ko], [P.DOWN_TIME - 1, 0], 'killed');
  return others;
}

/** A police car on patrol in place `i`, `x` pixels along the street, standing, facing west. */
const putPatrol = async (vice, w, i, x, fields = {}) => {
  const c = await putTrafficCar(vice, Q, w, i, { x, y: 24, dir: 2, cruise: 0, col: WHITE, ...fields });
  c.patrol = 1;
  await vice.write(Q['police.patrol'] + i, [1]);
  return c;
};

/** Whether the panel, a few frames on, has the radio's OFFICER DOWN. */
const radio = async (vice, w) => {
  for (let k = 1; k <= 5; k++) await pass(vice, Q, w, 0, `the message, ${k} frames`);
  return (await readPanel(vice)).some((r) => r.startsWith('RADIO: OFFICER DOWN.'));
};

test('officer down, seen by an officer on foot: the heat up to 3, every police car with an officer at the wheel chases, and the radio says so', () =>
  quietRun(async (vice, w) => {
    const [far, wreck] = await stabOfficer(vice, w, async () => [
      await putPatrol(vice, w, 0, 450),                         // far from it all, but it chases too
      await putPatrol(vice, w, 1, 300, { wreck: 1 }),           // an empty one does not
      await putPerson(vice, Q, w.people, 2, { x: 300, y: 24, way: 2, spd: P.COP_PACE, col: P.OFFICER, officer: 1 }),
    ]);
    assert.deepEqual([w.heat.level, w.heat.points], [3, 2 * 60], 'heat 3');
    assert.deepEqual([far.cop, far.patrol, far.cruise], [1, 0, 255], 'the far patrol car chases');
    assert.deepEqual([wreck.cop, wreck.patrol], [0, 1], 'the empty one does not');
    assert.ok(await radio(vice, w), 'the radio');
  }));

for (const { name, before, after } of [
  { name: 'the same', after: 2 * 60 },
  { name: 'with heat 3 already, the 28 and no more', before: { level: 3, points: 2 * 60 }, after: 2 * (60 + 28) },
]) {
  test(`officer down, seen by a police car within 150 pixels: ${name}`, () =>
    quietRun(async (vice, w) => {
      const [near] = await stabOfficer(vice, w, async () => [await putPatrol(vice, w, 0, 350)], before); // 140 from them
      assert.deepEqual([w.heat.level, w.heat.points], [3, after], 'heat 3');
      assert.deepEqual([near.cop, near.patrol, near.cruise], [1, 0, 255], 'it chases');
      assert.ok(await radio(vice, w), 'the radio');
    }));
}

test('an officer killed with nobody to see it is only the 28 heat: an officer who is down sees nothing, a car too far', () =>
  quietRun(async (vice, w) => {
    const [far] = await stabOfficer(vice, w, async () => {
      const c = await putPatrol(vice, w, 0, 450);
      const lying = await putPerson(vice, Q, w.people, 2, { x: 250, y: 24, way: 2, spd: P.COP_PACE, col: P.OFFICER, officer: 1 });
      lying.down = 200;
      await vice.write(Q['people.down'] + 2, [200]);
      await putPerson(vice, Q, w.people, 1, { x: 340, y: 24, way: 0, spd: P.COP_PACE, col: P.OFFICER, officer: 1 }); // 130 away
      return [c];
    });
    assert.deepEqual([w.heat.level, w.heat.points], [2, 2 * 8 + 2 * 28], 'the 28');
    assert.deepEqual([far.cop, far.patrol], [0, 1], 'nobody chases');
    assert.ok(!(await radio(vice, w)), 'no radio');
  }));

test('an officer on foot near the player radios for backup: two patrol cars chase, the radio says so, and nobody calls again for 15 seconds', () =>
  quietRun(async (vice, w) => {
    await putOnFoot(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    await putHeat(vice, Q, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    const [last, middle, first] = [await putPatrol(vice, w, 0, 600), await putPatrol(vice, w, 1, 650), await putPatrol(vice, w, 2, 700)];
    const wreck = await putPatrol(vice, w, 3, 550, { wreck: 1 }); // (an empty police car sends nobody)
    await putPerson(vice, Q, w.people, 2, { x: 300, y: 24, way: 2, spd: P.COP_PACE, col: P.OFFICER, officer: 1 }); // 100 away
    await pass(vice, Q, w, 0, 'the officer near');
    assert.deepEqual([first, middle].map((c) => [c.cop, c.patrol, c.cruise]), [[1, 0, 255], [1, 0, 255]], 'two patrol cars chase');
    assert.deepEqual([last.cop, last.patrol, wreck.cop], [0, 1, 0], 'no more than two, and not the empty one');
    assert.equal(w.backupWait, OFFICERS.RADIO_WAIT, 'the wait');
    const wait = await vice.read(Q['police.backup_wait'], 2);
    assert.equal(wait[0] | wait[1] << 8, OFFICERS.RADIO_WAIT, 'the wait, in the program');
    for (let k = 1; k <= 5; k++) await pass(vice, Q, w, 0, `the message, ${k} frames`);
    assert.ok((await readPanel(vice)).some((r) => r.startsWith('RADIO: FOOT PURSUIT. REQUESTING BACKUP.')), 'the radio');
    for (let k = 1; k <= 20; k++) await pass(vice, Q, w, 0, `the officer still near, ${k} frames`);
    assert.deepEqual([last.cop, last.patrol], [0, 1], 'nobody calls again while the wait lasts');
    w.backupWait = 1;
    await vice.write(Q['police.backup_wait'], [1, 0]);
    await pass(vice, Q, w, 0, 'the wait over');
    assert.deepEqual([last.cop, last.patrol], [1, 0], 'then the officer calls the last one');
  }));

test('a patrol car a radio call sends is switched on as it is sent, and heard from twice as far: the siren once it is within 300 pixels, and the border black', () =>
  quietRun(async (vice, w) => {
    const [sent, seer] = await stabOfficer(vice, w, async () => [
      await putPatrol(vice, w, 0, 520), // 320 pixels off
      await putPerson(vice, Q, w.people, 2, { x: 325, y: 24, way: 2, spd: P.COP_PACE, col: P.OFFICER, officer: 1 }), // 115 from them, 125 from the player
    ]);
    assert.deepEqual([w.heat.level, sent.cop, sent.patrol], [3, 1, 0], 'officer down: it chases');
    assert.equal(sent.lit, 0x81, 'switched on as it is sent, and marked as answering the call');
    assert.deepEqual([...(await vice.read(Q['police.lit_on'], 1))], [0x81], 'in the program too');
    // The officer who saw it goes (nobody else near to sound the siren), and the car comes.
    seer.on = 0;
    await vice.write(Q['people.on'] + 2, [0]);
    const gaps = [sent.px - w.player.px];
    for (let k = 1; k <= 150 && !w.traffic.tone; k++) {
      await pass(vice, Q, w, 0, `it comes, ${k} frames`);
      gaps.push(sent.px - w.player.px);
    }
    assert.notEqual(w.traffic.tone, 0, `the siren heard (${gaps})`);
    const [before, at] = gaps.slice(-2);
    assert.ok(before > 301 && at <= 301 && at > 150, `heard from 301 pixels, not from further (${gaps})`);
    assert.deepEqual([sent.lit, w.traffic.around], [0x81, 0], 'still marked; no police around');
    assert.equal(await border(vice), 0, 'the border black: the siren only');
  }));

test('a police car is no longer answering a call once its siren goes off, or once the player takes it: then heard from 150 pixels only', () =>
  quietRun(async (vice, w) => {
    await putOnFoot(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    await putHeat(vice, Q, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    /** Police car `i`, `x` pixels along, answering a call, its officer out (it stays where it is). */
    const answering = async (i, x) => {
      const c = await putTrafficCar(vice, Q, w, i, { x, y: 24, dir: 0, cruise: 0, col: WHITE, wreck: 2 });
      Object.assign(c, { cop: 1, lit: 0x81 });
      await vice.write(Q['police.cop'] + i, [1]);
      await vice.write(Q['police.lit_on'] + i, [0x81]);
      return c;
    };
    const far = await answering(0, 450); // 250 pixels off, out of view
    // (A wreck in view: with no heat, every switch goes off the first time a car is shown, police.lit_shade.)
    await putTrafficCar(vice, Q, w, 2, { x: 120, y: 24, dir: 0, cruise: 0, col: 5, wreck: 1 });
    for (let k = 1; k <= 3; k++) await pass(vice, Q, w, 0, `one answering a call 250 pixels off, ${k} frames`);
    assert.deepEqual([far.lit, w.traffic.around], [0x81, 0], 'on and marked; no police around');
    assert.notEqual(w.traffic.tone, 0, 'the siren heard');
    // Its siren off (a donut: no heat), and on again with heat: no longer answering, not heard from 250 pixels.
    Object.assign(w.pickups.items[0], { col: 200 >> 4, row: 24 >> 4, kind: DONUT });
    for (const [name, value] of [['col', 200 >> 4], ['row', 24 >> 4], ['kind', DONUT]]) await vice.write(Q[`pickups.${name}`], [value]);
    let k = 0;
    while (w.heat.level && k < 20) await pass(vice, Q, w, 0, `a donut, ${++k} frames`);
    await pass(vice, Q, w, 0, 'no heat');
    assert.deepEqual([w.heat.level, far.lit], [0, 0], 'no heat: its siren off');
    await putHeat(vice, Q, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    for (let k = 1; k <= 3; k++) await pass(vice, Q, w, 0, `heat again, ${k} frames`);
    assert.deepEqual([far.lit, w.traffic.tone], [1, 0], 'on again, no longer answering: not heard from 250 pixels');
    // One answering a call, taken: the player's switch on, not answering; left, it is heard from 150 pixels only.
    const near = await answering(1, 212);
    await pass(vice, Q, w, 0, 'one answering a call beside the player');
    assert.equal(near.lit, 0x81, 'marked');
    await inOrOut(vice, w, 0, 'getting in');
    assert.deepEqual([w.traffic.stolen, w.traffic.mineOn], [1, 1], 'the player\'s, its switch on');
    assert.deepEqual([...(await vice.read(Q['police.mine_on'], 1))], [1], 'no longer answering, in the program too');
    await inOrOut(vice, w, 1, 'getting out');
    const left = w.traffic.cars[w.traffic.mine];
    assert.deepEqual([left.cop, left.wreck, left.lit], [1, 2, 1], 'left with its switch on, not answering');
  }));

// ---------- a stolen police car ----------
// Taking one from its officer is a crime, and the police know the car when they see it. At its wheel, Space is the
// player's own switch for its lights and siren.

/** On foot in the street, a police car coming west at them: it stops for them, and they walk up and get in. */
async function carjackCop(vice, w) {
  await putOnFoot(vice, Q, w, 200, 24, 0);
  for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
  const cop = await putTrafficCar(vice, Q, w, 0, { x: 250, y: 24, dir: 2, cruise: 255, col: WHITE });
  cop.cop = 1;
  await vice.write(Q['police.cop'], [1]);
  let i = 0;
  while (w.player.on && i < 200) {
    const near = Math.abs(cop.px - w.player.px) < 16;
    await pass(vice, Q, w, near ? (i & 1 ? JOY.FIRE : 0) : JOY.RIGHT, `up to the police car and in, ${++i} frames`);
  }
  assert.equal(w.player.on, 0, `in the police car (${i} frames)`);
  assert.equal(w.traffic.stolen, 1, 'a stolen police car');
}

/** Out of the car, or into the one in reach, by pressing fire. */
async function inOrOut(vice, w, on, what) {
  let i = 0;
  while (w.player.on !== on && i < 60) await pass(vice, Q, w, i++ & 1 ? JOY.FIRE : 0, `${what}, ${i} frames`);
  assert.equal(w.player.on, on, what);
}

test('a police car taken from its officer is 16 heat and the heat straight up to 2; out of it, it is an empty police car; driving one near the police at heat 1 puts the heat up to 2', () =>
  quietRun(async (vice, w) => {
    await carjackCop(vice, w);
    assert.deepEqual([w.heat.level, w.heat.points], [2, 2 * 25], 'heat 2, in the one rise, for taking it from its officer');
    // Out of it: no longer stolen, and the car is an empty police car.
    await inOrOut(vice, w, 1, 'getting out');
    assert.equal(w.traffic.stolen, 0);
    const left = w.traffic.cars[w.traffic.mine];
    assert.deepEqual([left.cop, left.wreck, left.col], [1, 2, WHITE], 'an empty police car');
    // With heat 1, back in it: no crime, but a stolen police car again.
    await putHeat(vice, Q, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    await inOrOut(vice, w, 0, 'back in');
    assert.equal(w.traffic.stolen, 1, 'a stolen police car');
    assert.deepEqual([w.heat.level, w.heat.points], [1, 2 * 8], 'an empty police car taken is no crime');
    // Another police car comes near (60 pixels off, standing): the heat goes straight up to 2, and the panel says so.
    const other = await putTrafficCar(vice, Q, w, 1, { x: w.car.px + 60, y: 24, dir: 2, cruise: 0, col: WHITE });
    other.cop = 1;
    await vice.write(Q['police.cop'] + 1, [1]);
    await pass(vice, Q, w, 0, 'the police see it');
    assert.deepEqual([w.heat.level, w.heat.points], [2, 2 * 25], 'heat 2, from its start');
    for (let k = 1; k <= 5; k++) await pass(vice, Q, w, 0, `the message, ${k} frames`);
    assert.ok((await readPanel(vice)).some((r) => r.startsWith('THE COPS KNOW THAT CRUISER.')), 'the panel says they know it');
  }));

test('with heat 2 already, a police car taken from its officer adds the 16 and no more', () =>
  quietRun(async (vice, w) => {
    await putHeat(vice, Q, w.heat, { level: 2, points: 2 * 30, cool: 60000 });
    await carjackCop(vice, w);
    assert.deepEqual([w.heat.level, w.heat.points], [2, 2 * 46], '16 more');
  }));

// Its switch, and what the panel says of it (the first 40 characters, a row).
const SIREN_ON = 'SIREN ON. TRAFFIC LAWS ARE NOW MORE OF A SUGGESTION.'.slice(0, 40), SIREN_OFF = 'SIREN OFF. BACK TO BEING A REGULAR CRIMINAL.'.slice(0, 40);

/** Space pressed once (down a frame, then let go), then `frames` more frames: the siren's tones those frames. */
async function space(vice, w, what, frames = 5) {
  await pass(vice, Q, w, JOY.SPACE, `${what}: Space down`);
  const tones = [];
  for (let k = 1; k <= frames; k++) {
    await pass(vice, Q, w, 0, `${what}, ${k} frames`);
    tones.push(w.traffic.tone);
  }
  return tones;
}

/** Whether a row of the panel starts with `line`. */
const says = async (vice, line) => (await readPanel(vice)).some((r) => r.startsWith(line));

test('at the wheel of a police car, Space is its switch, at any heat: with no heat it alone sounds the siren, and the panel says on and off', () =>
  quietRun(async (vice, w) => {
    await putOnFoot(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    const cruiser = await putTrafficCar(vice, Q, w, 1, { x: 212, y: 24, dir: 0, cruise: 0, col: WHITE, wreck: 2 });
    cruiser.cop = 1;
    await vice.write(Q['police.cop'] + 1, [1]);
    await inOrOut(vice, w, 0, 'getting in');
    assert.deepEqual([w.traffic.stolen, w.traffic.mineOn, w.heat.level], [1, 0, 0], 'stolen, its switch off, no heat');
    for (let k = 1; k <= 5; k++) await pass(vice, Q, w, 0, `in it, ${k} frames`);
    assert.equal(w.traffic.tone, 0, 'no siren');
    const tones = await space(vice, w, 'switched on', 3);
    assert.equal(w.traffic.mineOn, 1, 'on');
    assert.ok(await says(vice, SIREN_ON), `the panel says it is on (${(await readPanel(vice)).join('|')})`);
    for (let k = 4; k <= 40; k++) {
      await pass(vice, Q, w, 0, `switched on, ${k} frames`);
      tones.push(w.traffic.tone);
    }
    assert.ok(/1+2{17}0?1/.test(tones.join('')), `the wail (${tones.join('')})`);
    assert.equal(await border(vice), 0, 'the border black: no police near');
    assert.equal(w.heat.level, 0, 'and no heat for it');
    // Held down: once only.
    for (let k = 1; k <= 10; k++) await pass(vice, Q, w, JOY.SPACE, `Space held, ${k} frames`);
    assert.equal(w.traffic.mineOn, 0, 'off: pressed once more');
    for (let k = 1; k <= 3; k++) await pass(vice, Q, w, 0, `let go, ${k} frames`);
    assert.equal(w.traffic.mineOn, 0, 'still off');
    assert.equal(w.traffic.tone, 0, 'the siren quiet');
    assert.ok(await says(vice, SIREN_OFF), 'the panel says it is off');
    // On again, and out of the car with no heat: the switch goes off, and the siren with it.
    await space(vice, w, 'on again');
    assert.equal(w.traffic.mineOn, 1);
    await inOrOut(vice, w, 1, 'getting out');
    const left = w.traffic.cars[w.traffic.mine];
    assert.deepEqual([left.cop, left.wreck, left.lit, w.traffic.stolen], [1, 2, 0, 0], 'an empty police car, its switch off');
    assert.equal(w.traffic.tone, 0, 'the siren quiet');
    await pass(vice, Q, w, JOY.SPACE, 'Space on foot');
    assert.equal(w.traffic.tone, 0, 'Space on foot is nothing');
  }));

test('left on with heat, the player\'s switch stays on in the car: the siren wails near it, and back in, it is on still', () =>
  quietRun(async (vice, w) => {
    await carjackCop(vice, w);
    assert.equal(w.heat.level, 2, 'heat 2');
    const was = w.traffic.mineOn;
    let tones = await space(vice, w, 'switched over');
    assert.equal(w.traffic.mineOn, was ^ 1);
    if (!w.traffic.mineOn) tones = await space(vice, w, 'switched on');
    assert.equal(w.traffic.mineOn, 1, 'on');
    assert.ok(tones.some((t) => t), `the siren wails (${tones.join('')})`);
    await inOrOut(vice, w, 1, 'getting out');
    const left = w.traffic.cars[w.traffic.mine];
    assert.deepEqual([left.cop, left.wreck, left.lit], [1, 2, 1], 'an empty police car, its switch on');
    tones = [];
    for (let k = 1; k <= 30; k++) {
      await pass(vice, Q, w, 0, `by it on foot, ${k} frames`);
      tones.push(w.traffic.tone);
    }
    assert.ok(/1+2{17}0?1/.test(tones.join('')), `the wail goes on (${tones.join('')})`);
    await inOrOut(vice, w, 0, 'back in');
    assert.deepEqual([w.traffic.stolen, w.traffic.mineOn], [1, 1], 'its switch on still');
    await space(vice, w, 'switched off');
    assert.equal(w.traffic.mineOn, 0, 'off');
    assert.equal(w.traffic.tone, 0, 'the siren quiet: no police near');
  }));

// ---------- hurt, and wasted ----------
// A car going fast hurts the player on foot. With no health left they wake up at the hospital, which bills $500; the
// police take the weapons only if they are about. With less than the bill it goes as a bust.

/** On foot in the street, a traffic car put right on them going flat out (cruise 255): it hits them next frame. */
async function carOnThem(vice, w, i = 0) {
  const c = await putTrafficCar(vice, Q, w, i, { x: w.player.px - 4, y: 24, dir: 0, cruise: 255, col: 5 });
  return c;
}
const hp = async (vice, L = Q) => (await vice.read(L['status.hp'], 1))[0];

test('a car going fast hurts the player on foot for its speed, and not again for 0.4 seconds', () =>
  quietRun(async (vice, w) => {
    await putOnFoot(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    assert.equal(await hp(vice), 100);
    await carOnThem(vice, w);
    await pass(vice, Q, w, 0, 'hit');
    assert.equal(w.hp, 100 - ((255 >> 3) - (255 >> 6)), 'its speed * 0.28, in pixels a second');
    assert.equal(await hp(vice), w.hp);
    for (let i = 1; i <= HURT.WAIT; i++) {
      await pass(vice, Q, w, 0, `just hit, ${i} frames`);
      assert.equal(await hp(vice), 72, 'nothing more for 0.4 seconds');
    }
  }));

test('a car hurts the player on foot by its body: its length along the way it faces, its width across', () =>
  quietRun(async (vice, w) => {
    await putOnFoot(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    // [the way it goes, then where it is put from the player (it is looked at where it was put), hit or not]
    for (const [dir, dx, dy, hit] of [[0, -12, 0, true], [0, -1, 8, false], [1, 7, -12, true], [1, 8, -1, false]]) {
      const before = w.hp;
      await putTrafficCar(vice, Q, w, 0, { x: w.player.px + dx, y: w.player.py + dy, dir, cruise: 255 });
      await pass(vice, Q, w, 0, `going ${dir ? 'south' : 'east'}, put ${dx}, ${dy} from them`);
      assert.equal(w.hp < before, hit, hit ? 'hit by its body' : 'just beside it');
      assert.equal(await hp(vice), w.hp);
      await putTrafficCar(vice, Q, w, 0, { x: w.player.px - 120, y: 24, dir: 0, cruise: 0 });
      for (let i = 1; i <= HURT.WAIT; i++) await pass(vice, Q, w, 0, `out of the way, ${i} frames`);
    }
  }));

test('with no health left the player is wasted: at the hospital, healed, billed $500, the weapons kept with no police about', () =>
  quietRun(async (vice, w) => {
    await putOnFoot(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    w.hp = 20;
    await vice.write(Q['status.hp'], [20]);
    w.money = 1234;
    await vice.write(Q['status.money'], bcd(1234));
    await vice.write(Q['status.ammo'], bcd(7).slice(0, 1)); // (one byte: what follows is the knife)
    await vice.write(Q['status.knife'], [1]);
    Object.assign(w.pickups, { ammo: 7, knife: 1 });
    await carOnThem(vice, w);
    const late = await missed(vice, Q);
    await pass(vice, Q, w, 0, 'wasted');
    await bannerAndPause(vice, w, 'FLATLINED', 'A PEDESTRIAN. IN THIS ECONOMY?');
    assert.deepEqual([w.player.x >> 8, w.player.y >> 8], HURT.HOSPITAL, 'at the hospital');
    assert.equal(await hp(vice), 100, 'healed');
    assert.equal(unbcd([...(await vice.read(Q['status.money'], 3))]), 734, '$500 billed');
    assert.equal(unbcd([...(await vice.read(Q['status.ammo'], 1)), 0, 0]), 7, 'the ammo kept');
    assert.equal((await vice.read(Q['status.knife'], 1))[0], 1, 'and the knife');
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `at the hospital, ${i} frames`);
    // (Late: the frame that goes down, which draws the banner's title, a letter at a time, before the pause; and the
    // one the pause ends in, which draws the screen at the hospital afresh.)
    assert.equal(await missed(vice, Q) - late, 2, 'only the frames that go down and come back are late');
    await assertPicture(vice, Q, w, 'at the hospital');
    assert.ok((await readPanel(vice)).some((r) => r.startsWith('ST. INVOICE HOSPITAL: AMBULANCE RIDE')), 'the bill');
  }));

test('wasted with the police about: the police take the weapons, and go', () =>
  quietRun(async (vice, w) => {
    await putOnFoot(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    const cop = await putTrafficCar(vice, Q, w, 1, { x: 300, y: 24, dir: 2, cruise: 0, col: WHITE });
    cop.cop = 1;
    await vice.write(Q['police.cop'] + 1, [1]);
    await putHeat(vice, Q, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    await pass(vice, Q, w, 0, 'the police about');
    assert.equal(w.traffic.around, 1);
    w.hp = 10;
    await vice.write(Q['status.hp'], [10]);
    w.money = 620;
    await vice.write(Q['status.money'], bcd(620));
    await vice.write(Q['status.ammo'], bcd(7).slice(0, 1)); // (one byte: what follows is the knife)
    await vice.write(Q['status.knife'], [1]);
    Object.assign(w.pickups, { ammo: 7, knife: 1 });
    await carOnThem(vice, w);
    await pass(vice, Q, w, 0, 'wasted');
    await bannerAndPause(vice, w, 'FLATLINED', 'A PEDESTRIAN. IN THIS ECONOMY?');
    assert.deepEqual([w.player.x >> 8, w.player.y >> 8], HURT.HOSPITAL);
    assert.equal(unbcd([...(await vice.read(Q['status.money'], 3))]), 120, '$500 billed');
    assert.equal((await vice.read(Q['status.ammo'], 1))[0], 0, 'the ammo taken');
    assert.equal((await vice.read(Q['status.knife'], 1))[0], 0, 'and the knife');
    assert.equal(w.heat.level, 0, 'no heat');
    assert.ok(w.traffic.cars.every((c) => !c.on || !c.cop), 'the police gone');
    assert.equal(await border(vice), 0, 'no siren');
    for (let i = 1; i <= 5; i++) await pass(vice, Q, w, 0, `at the hospital, ${i} frames`);
    const rows = await readPanel(vice);
    assert.ok(rows.some((r) => r.startsWith('AMBULANCE RIDE BILLED. THE POLICE KEPT')), `the line says so (${rows.join(' | ')})`);
  }));

// The fine by the heat at the arrest (mselin/gta-c64#144); with less than it, jail (mselin/Sleazeburg64#194).
for (const [heat, left] of [[0, 495 - 100], [2, 495 - 250]]) {
  test(`wasted with less than the bill at heat ${heat}, it goes as a bust: the weapons taken, $${left} left, at the police station`, () =>
    quietRun(async (vice, w) => {
      await putOnFoot(vice, Q, w, 200, 24, 0);
      for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
      await putHeat(vice, Q, w.heat, { level: heat, points: H.LEVELS[heat], cool: 60000 });
      w.hp = 10;
      await vice.write(Q['status.hp'], [10]);
      w.money = 495;
      await vice.write(Q['status.money'], bcd(495));
      await vice.write(Q['status.ammo'], bcd(7).slice(0, 1)); // (one byte: what follows is the knife)
      await vice.write(Q['status.knife'], [1]);
      Object.assign(w.pickups, { ammo: 7, knife: 1 });
      await carOnThem(vice, w);
      await pass(vice, Q, w, 0, 'wasted');
      await bannerAndPause(vice, w, 'FLATLINED', 'A PEDESTRIAN. IN THIS ECONOMY?');
      assert.deepEqual([w.player.x >> 8, w.player.y >> 8], BUSTED.STATION, 'at the police station');
      assert.equal(await hp(vice), 100, 'healed');
      assert.equal(unbcd([...(await vice.read(Q['status.money'], 3))]), left, `the fine at heat ${heat}`);
      assert.equal((await vice.read(Q['status.ammo'], 1))[0], 0, 'the ammo taken, with no police about');
      assert.equal((await vice.read(Q['status.knife'], 1))[0], 0, 'and the knife');
      for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `at the station, ${i} frames`);
      await assertPicture(vice, Q, w, 'at the police station');
      assert.ok((await readPanel(vice)).includes('BUSTED. YOUR WEAPONS ARE NOW EVIDENCE'), 'the forfeiture line');
    }));
}

// ---------- jail, and a new game ----------
// Going down with less than the fine is the end of the game: jail, and fire for a new one, which starts as every game
// does, on foot outside St. Invoice hospital.

test('wasted with less than the bill at heat 5 and less than its $1000 fine: jail, and fire for a new game', () =>
  quietRun(async (vice, w) => {
    await putOnFoot(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    await putHeat(vice, Q, w.heat, { level: 5, points: H.LEVELS[5], cool: 60000 });
    w.hp = 10;
    await vice.write(Q['status.hp'], [10]);
    w.money = 495;
    await vice.write(Q['status.money'], bcd(495));
    await vice.write(Q['status.ammo'], bcd(7).slice(0, 1)); // (one byte: what follows is the knife)
    await vice.write(Q['status.knife'], [1]);
    Object.assign(w.pickups, { ammo: 7, knife: 1 });
    await carOnThem(vice, w);
    await pass(vice, Q, w, 0, 'wasted');
    await jailTillFire(vice, w);
  }));

for (const [money, jail] of [[99, true], [100, false]]) {
  test(`busted at heat 1 with $${money}: ${jail ? 'less than the $100 fine, jail, and fire for a new game' : 'exactly the fine, paid, and on'}`, () =>
    quietRun(async (vice, w) => {
      await copNear(vice, w, 30, { onFoot: true });
      w.money = money;
      await vice.write(Q['status.money'], bcd(money));
      let i = 0;
      while (w.heat.level && i < 400) await pass(vice, Q, w, 0, `the officer comes, ${++i} frames`);
      assert.equal(w.heat.level, 0, `busted (${i} frames)`);
      if (jail) return jailTillFire(vice, w);
      await bannerAndPause(vice, w, 'BUSTED', 'YOU HAVE THE RIGHT TO REMAIN BROKE');
      assert.deepEqual([w.player.x >> 8, w.player.y >> 8], BUSTED.STATION, 'at the police station');
      assert.equal(unbcd([...(await vice.read(Q['status.money'], 3))]), 0, 'the $100 paid');
    }));
}

// ---------- the game won ----------

test('with $25000 the game is won, heat or not, and with a dollar less it is not; still, with the last words, till fire for a new game with nothing', () =>
  quietRun(async (vice, w) => {
    const put = async (money) => {
      w.money = money;
      await vice.write(Q['status.money'], bcd(money));
      await vice.write(Q['status.changed'], [1]);
    };
    await putCar(vice, Q, w, 200, 24);
    await putHeat(vice, Q, w.heat, { level: 3, points: H.LEVELS[3], cool: 60000 });
    await vice.write(Q['status.ammo'], bcd(7).slice(0, 1)); // (one byte: what follows is the knife)
    await vice.write(Q['status.knife'], [1]);
    Object.assign(w.pickups, { ammo: 7, knife: 1 });
    await put(24999);
    for (let i = 1; i <= 10; i++) await pass(vice, Q, w, 0, `a dollar short, ${i} frames`);
    assert.equal(w.paused, 0, 'on');
    await put(25000);
    for (let i = 1; i <= 3 && !w.paused; i++) await pass(vice, Q, w, 0, `enough, ${i} frames`);
    assert.equal(w.downKind, 'won');
    assert.ok((await readPanel(vice))[0].startsWith('$025000'), 'the panel has the money');
    await overTillFire(vice, w, WON, 25000);
  }));

// Big Honk in the new game (mselin/Sleazeburg64#225): the other jail tests' build leaves him out.
const honking = assemble('busted-honk', { defs: { SPAWN: 0 } });
test('busted with less than the fine, and fire for a new game: Big Honk back on the west bank, as a game starts', () =>
  withProgram(honking.prg, async (vice) => {
    const L = honking.labels;
    await vice.runTo(L.ready);
    const w = new World({ traffic: { spawn: false } });
    await pass(vice, L, w, 0, 'first');
    await copNear(vice, w, 30, { onFoot: true, L });
    w.money = 99;
    await vice.write(L['status.money'], bcd(99));
    let i = 0;
    while (w.heat.level && i < 400) await pass(vice, L, w, 0, `the officer comes, ${++i} frames`);
    assert.equal(w.heat.level, 0, `busted (${i} frames)`);
    // Somewhere else on the bank, flapping, a way picked and a while to go, his random numbers further on.
    await putHonk(vice, L, w.honk, { x: 900 << 8, y: 1000 << 8, way: 2, wait: 40, flap: 20, jay: 3, seed: 0x33 });
    await jailTillFire(vice, w, L);
    // (pass has held him to the model all along: here he is where a game starts him, a step or so on.)
    assert.ok(Math.abs(w.honk.px - HONK.X) <= 2 && Math.abs(w.honk.py - HONK.Y) <= 2, `at (${w.honk.px}, ${w.honk.py})`);
    assert.equal(w.honk.flap, 0, 'not flapping');
  }));

// As shipped (WAKE: the Makefile), the first game starts at St. Invoice hospital too (mselin/Sleazeburg64#228).
const waking = assemble('wake', { defs: { WAKE: 1 } });
test('built as shipped, the first game starts as a new game does: on foot outside St. Invoice hospital, a light blue car parked beside it, no pickup by it', () =>
  withProgram(waking.prg, async (vice) => {
    const L = waking.labels;
    await vice.runTo(L.ready);
    const w = new World({ wake: true });
    // Fire held from the title page (foot.init counts it as held): it does nothing.
    await pass(vice, L, w, JOY.FIRE, 'first, fire held from the start');
    assert.deepEqual([w.player.on, w.player.arm], [1, 0], 'fire does nothing');
    assert.deepEqual([w.player.on, w.player.x >> 8, w.player.y >> 8, w.player.face], [1, ...HURT.HOSPITAL, 0], 'on foot at the hospital, facing east');
    assert.equal((await vice.read(L['foot.on'], 1))[0], 1, 'on foot');
    assert.deepEqual([...(await vice.read(L.cam_lo, 4))], [WAKE[0] & 0xff, WAKE[1] & 0xff, WAKE[0] >> 8, WAKE[1] >> 8], 'the window on the hospital');
    // The car, 40 pixels east, parked as the player leaves one, in the last place (pass compares the traffic).
    const last = w.traffic.n - 1, car = w.traffic.cars[last];
    assert.deepEqual([car.on, car.px, car.py, car.sp, car.face, car.col, car.cop], [1, ...WAKE_CAR.at, 0, 0, WAKE_CAR.colour, 0], 'a light blue car standing beside it, facing east');
    assert.equal((await vice.read(L['traffic.mine'], 1))[0], last, 'the player\'s');
    for (const p of w.pickups.items) assert.ok(Math.abs(p.col - (HURT.HOSPITAL[0] >> 4)) > PICKUPS.CLEAR || Math.abs(p.row - (HURT.HOSPITAL[1] >> 4)) > PICKUPS.CLEAR, `no pickup by the hospital (${p.col},${p.row})`);
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `${i} frames`);
    assert.equal((await readPanel(vice))[2], 'YOU WAKE UP OUTSIDE ST. INVOICE HOSPITAL', 'the first message');
    await assertPicture(vice, L, w, 'at the hospital');
    await pass(vice, L, w, 0, 'after the picture'); // (assertPicture stops partway into a pass)
    let i = 0;
    while (w.player.reach(w.traffic) < 0 && i < 60) await pass(vice, L, w, JOY.RIGHT, `to the car, ${++i} frames`);
    await pass(vice, L, w, 0, 'at the car');
    await pass(vice, L, w, JOY.FIRE, 'fire: in');
    assert.deepEqual([w.player.on, w.car.colour, w.traffic.stolen], [0, WAKE_CAR.colour, 0], `in the light blue car (${i} frames to it)`);
  }));

// ---------- officers shoot ----------

/** On foot in the street, heat `level`, an officer 60 pixels east, coming; the player walking west, away. */
async function officerAfter(vice, w, level) {
  await putOnFoot(vice, Q, w, 200, 24, 4);
  for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
  await putHeat(vice, Q, w.heat, { level, points: [0, 8, 25, 60][level] * 2, cool: 60000 });
  return putPerson(vice, Q, w.people, 3, { x: 260, y: 24, way: 2, spd: P.COP_PACE, col: P.OFFICER, officer: 1 });
}
const ownBullets = (w) => w.people.bullets.filter((b) => b.ticks && b.own);

test('from heat 3 an officer within 95 pixels shoots at the player: 11 health a hit, and again 1.1 to 1.7 seconds later', () =>
  quietRun(async (vice, w) => {
    await officerAfter(vice, w, 3);
    let i = 0;
    while (!ownBullets(w).length && i < 20) await pass(vice, Q, w, JOY.LEFT, `the officer comes, ${++i} frames`);
    assert.equal(ownBullets(w).length, 1, `a shot (${i} frames)`);
    assert.ok(w.aim[3] >= 55 && w.aim[3] <= 86, `the next in 55 to 86 frames (${w.aim[3]})`);
    while (ownBullets(w).length && i < 60) await pass(vice, Q, w, JOY.LEFT, `the shot flies, ${++i} frames`);
    assert.equal(w.hp, 100 - 11, 'it hits: 11 health');
    assert.equal(await hp(vice), 89);
    let shots = 1;
    for (let k = 1; k <= 90 && shots < 2; k++) {
      await pass(vice, Q, w, JOY.LEFT, `walking away, ${k} frames`);
      if (ownBullets(w).length) shots++;
    }
    assert.equal(shots, 2, 'and another');
  }));

test('below heat 3, officers do not shoot', () =>
  quietRun(async (vice, w) => {
    await officerAfter(vice, w, 2);
    for (let i = 1; i <= 40; i++) {
      await pass(vice, Q, w, JOY.LEFT, `the officer comes, ${i} frames`);
      assert.equal(ownBullets(w).length, 0);
    }
  }));

test('shot dead by an officer, the player is wasted and the police keep the weapons', () =>
  quietRun(async (vice, w) => {
    await officerAfter(vice, w, 3);
    w.hp = 5;
    await vice.write(Q['status.hp'], [5]);
    w.money = 1234; // (enough for the bill: at the hospital)
    await vice.write(Q['status.money'], bcd(1234));
    await vice.write(Q['status.ammo'], bcd(7).slice(0, 1)); // (one byte: what follows is the knife)
    await vice.write(Q['status.knife'], [1]);
    Object.assign(w.pickups, { ammo: 7, knife: 1 });
    let i = 0;
    while (w.heat.level && i < 60) await pass(vice, Q, w, JOY.LEFT, `shot at, ${++i} frames`);
    await bannerAndPause(vice, w, 'FLATLINED', 'RESISTING ARREST. ALLEGEDLY.');
    assert.deepEqual([w.player.x >> 8, w.player.y >> 8], HURT.HOSPITAL, `wasted (${i} frames)`);
    assert.equal((await vice.read(Q['status.ammo'], 1))[0], 0, 'the ammo taken');
    assert.equal((await vice.read(Q['status.knife'], 1))[0], 0, 'and the knife');
  }));

// ---------- patrol cars ----------
// With no heat the police are about all the same, driving as traffic does, until they have a reason to chase.

test('with no heat, one new car in eight or so is a police car on patrol: white, driving as traffic does', () =>
  run(async (vice, w) => {
    let patrols = 0, cars = 0;
    for (let i = 1; i <= 3000 && patrols < 1; i++) {
      const before = w.traffic.cars.map((c) => c.on);
      await pass(vice, L, w, 0, `no heat, ${i} frames`);
      w.traffic.cars.forEach((c, k) => {
        if (!c.on || before[k]) return;
        cars++;
        if (!c.patrol) return;
        patrols++;
        assert.equal(c.col, WHITE, 'white');
        assert.equal(c.cop, 0, 'not chasing');
        assert.ok(c.cruise >= 120 && c.cruise < 184, 'at a traffic car\'s speed');
      });
    }
    assert.ok(patrols >= 1, `a patrol car (of ${cars} new cars)`);
  }));

/** A patrol car (manned, standing) put 60 pixels east of the player's car. */
async function patrolNear(vice, w, i = 0) {
  const c = await putTrafficCar(vice, Q, w, i, { x: w.car.px + 60, y: 24, dir: 2, cruise: 0, col: WHITE });
  c.patrol = 1;
  await vice.write(Q['police.patrol'] + i, [1]);
  return c;
}

test('with heat, a patrol car near the player joins the chase', () =>
  quietRun(async (vice, w) => {
    await putCar(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    await putHeat(vice, Q, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    const c = await patrolNear(vice, w);
    await pass(vice, Q, w, 0, 'the patrol car sees them');
    assert.deepEqual([c.cop, c.patrol, c.cruise], [1, 0, 255], 'chasing now');
    assert.equal(w.traffic.around, 1, 'the police around');
  }));

test('with no heat, a patrol car sees a stolen police car: heat 2, and they say so', () =>
  quietRun(async (vice, w) => {
    // An empty police car to take (no heat for that: no driver).
    await putOnFoot(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    const cruiser = await putTrafficCar(vice, Q, w, 1, { x: 212, y: 24, dir: 0, cruise: 0, col: WHITE, wreck: 1 });
    cruiser.cop = 1;
    await vice.write(Q['police.cop'] + 1, [1]);
    let i = 0;
    while (w.player.on && i < 20) await pass(vice, Q, w, i++ & 1 ? JOY.FIRE : 0, `getting in, ${i} frames`);
    assert.equal(w.player.on, 0, 'in it');
    assert.deepEqual([w.traffic.stolen, w.heat.level], [1, 0], 'stolen, and no heat yet');
    for (let k = 1; k <= 10; k++) await pass(vice, Q, w, 0, `no police about, ${k} frames`);
    assert.equal(w.heat.level, 0);
    await patrolNear(vice, w, 0);
    await pass(vice, Q, w, 0, 'a patrol car sees it');
    assert.deepEqual([w.heat.level, w.heat.points], [2, 2 * 25], 'heat 2');
    for (let k = 1; k <= 5; k++) await pass(vice, Q, w, 0, `the message, ${k} frames`);
    assert.ok((await readPanel(vice)).some((r) => r.startsWith('THE COPS KNOW THAT CRUISER.')));
  }));

// ---------- the police and the pavement ----------
// Driving on it is a crime only where the police see it.

const PAVE_LINES = ['OFFICER: THAT IS A SIDEWALK, NOT A SHORTCUT.', 'POLICE: SIDEWALKS ARE FOR PEDESTRIANS AND PARKING TICKETS.',
  'THE COPS SAW THAT. THE PAVEMENT IS NOT A LANE.', 'DRIVING ON THE SIDEWALK. IN FRONT OF THE POLICE. BOLD.'].map((l) => l.slice(0, 40));

/** The player's car on the pavement down the west side of the first block, facing south; a police car by it. */
async function onThePavement(vice, w, { patrol, level }) {
  await putCar(vice, Q, w, 40, 60, 0x4000);
  for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
  const c = await putTrafficCar(vice, Q, w, 0, { x: 24, y: 120, dir: 1, cruise: 0, col: WHITE });
  if (patrol) {
    c.patrol = 1;
    await vice.write(Q['police.patrol'], [1]);
  } else {
    c.cop = 1;
    await vice.write(Q['police.cop'], [1]);
  }
  if (level) await putHeat(vice, Q, w.heat, { level, points: 2 * 8, cool: 60000 });
}
/** Up held till the heat's points are no longer `before`: how many frames it took. */
async function drive(vice, w, before) {
  let i = 0;
  while (w.heat.points === before && i < 60) await pass(vice, Q, w, JOY.UP, `driving down the pavement, ${++i} frames`);
  return i;
}

test('driving on the pavement where a patrol car sees it, even with no heat: 4 heat, and a line from the police', () =>
  quietRun(async (vice, w) => {
    await onThePavement(vice, w, { patrol: true });
    const i = await drive(vice, w, 0);
    assert.equal(w.heat.points, 2 * 4, `4 heat (${i} frames)`);
    for (let k = 1; k <= 3; k++) await pass(vice, Q, w, JOY.UP, `on, ${k} frames`);
    const rows = await readPanel(vice);
    assert.ok(rows.some((r) => PAVE_LINES.includes(r)), `a line from the police (${rows[2]})`);
    for (let k = 1; k <= 40; k++) {
      await pass(vice, Q, w, JOY.UP, `still on the pavement, ${k} frames`);
      assert.equal(w.heat.points, 2 * 4, 'no more than once every 3 seconds');
    }
  }));

test('with heat, a chasing police car sees it too; standing still on the pavement is nothing', () =>
  quietRun(async (vice, w) => {
    await onThePavement(vice, w, { patrol: false, level: 1 });
    for (let k = 1; k <= 5; k++) {
      await pass(vice, Q, w, 0, `standing on the pavement, ${k} frames`);
      assert.equal(w.heat.points, 2 * 8, 'standing still: nothing');
    }
    await drive(vice, w, 2 * 8);
    assert.equal(w.heat.points, 2 * 12, '4 heat more');
  }));

// ---------- the paint shop ----------

test('the paint shop: with heat, $200 for no heat and a new colour, at most every 4 seconds; with less, nothing', () =>
  quietRun(async (vice, w) => {
    const [x, y] = PAINT.AT;
    await putCar(vice, Q, w, x, y, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put by the paint shop, ${i} frames`);
    w.money = 150;
    await vice.write(Q['status.money'], bcd(150));
    await putHeat(vice, Q, w.heat, { level: 1, points: 2 * 8, cool: 60000 });
    await pass(vice, Q, w, 0, 'at the paint shop with $150');
    assert.equal(w.heat.level, 1, 'not enough money: still heat');
    for (let k = 1; k <= 3; k++) await pass(vice, Q, w, 0, `the line, ${k} frames`);
    assert.ok((await readPanel(vice)).some((r) => r.startsWith('PAINT & PRAY: NO CASH, NO ABSOLUTION.')));
    w.money = 450;
    await vice.write(Q['status.money'], bcd(450));
    const colour = w.car.colour;
    let i = 0;
    while (w.heat.level && i < 250) await pass(vice, Q, w, 0, `waiting at the paint shop, ${++i} frames`);
    assert.equal(i, 201 - 3, 'again 4 seconds after the first time (the 200 frames, then the next; 3 of them passed above)');
    assert.equal(w.heat.level, 0, 'no heat');
    assert.equal(unbcd([...(await vice.read(Q['status.money'], 3))]), 250, '$200 less');
    assert.notEqual(w.car.colour, colour, 'a new colour');
    for (let k = 1; k <= 3; k++) await pass(vice, Q, w, 0, `the line, ${k} frames`);
    assert.ok((await readPanel(vice)).some((r) => r.startsWith('PAINT & PRAY: NEW COLOUR, SAME SINS.')));
    await assertPicture(vice, Q, w, 'in a new colour');
  }));

// ---------- the helicopter ----------
// At heat 5 the police helicopter comes from out of sight and stays over the player, its searchlight on them; below
// it, it leaves (src/heli.asm; heli-model.mjs, held to the program in pass()).

const HELI_SAYS = 'HELICOPTER OVERHEAD. SMILE'; // (a long line: it scrolls)
const s16 = (v) => ((v & 0xffff) ^ 0x8000) - 0x8000;

/**
 * On foot in the street at the top of the city, heat 5 that will not cool in the test: until it is over them.
 * Gives the count of late frames once they are there (the frame after putting them redraws the window).
 */
async function overhead(vice, w) {
  await putOnFoot(vice, Q, w, 200, 24, 0);
  for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
  const late = await missed(vice, Q);
  await putHeat(vice, Q, w.heat, { level: 5, points: H.LEVELS[5], cool: 60000 });
  await pass(vice, Q, w, 0, 'heat 5');
  assert.ok(w.heli.about, 'it comes');
  assert.equal(Math.abs(s16(w.heli.d[1]) >> 8), 120, 'from 120 pixels above or below');
  assert.equal(w.heli.d[0], 0, 'straight above or below');
  assert.equal(w.heli.shown, null, 'out of sight');
  let i = 0;
  while (!w.heli.over && i < 300) await pass(vice, Q, w, 0, `the helicopter coming, ${++i} frames`);
  assert.ok(w.heli.over, `over the player (${i} frames)`);
  return late;
}

test('at heat 5 the police helicopter comes from out of sight, its searchlight follows the player, the panel says so once, and the heat does not cool while it is overhead', () =>
  quietRun(async (vice, w) => {
    const late = await overhead(vice, w);
    assert.equal(w.heli.shown?.length, 3, 'the rotor, the body and the searchlight are in view');
    assert.deepEqual(w.list.slice(0, 3), w.heli.shown, 'listed first: the body, then the rotor, to be on top of it');
    const [front, back] = plan(w.list).filter((p) => p.x === w.heli.shown[0].x && p.y === w.heli.shown[0].y).sort((p, q) => p.hw - q.hw);
    assert.ok(front.colour & OVER && back.colour & 0x80, 'the rotor in front of the body');
    const rows = await readPanel(vice);
    assert.ok(rows.some((r) => r.includes(HELI_SAYS)), `the panel says so (${rows.join(' | ')})`);
    await assertPicture(vice, Q, w, 'the searchlight on the player');
    await pass(vice, Q, w, 0, 'after the picture');
    // Overhead with no police car near: however little time is left, no cooling.
    await putHeat(vice, Q, w.heat, { level: 5, points: H.LEVELS[5], cool: 3 });
    for (let k = 1; k <= 60; k++) {
      await pass(vice, Q, w, 0, `overhead, ${k} frames`);
      assert.ok(w.heli.over, 'over the player still, drifting round them');
      assert.equal(w.heat.level, 5, 'the heat does not cool');
    }
    // It follows: walking right, then down, it keeps up, facing the way it goes, and is over them again once
    // they stop.
    for (let k = 1; k <= 80; k++) await pass(vice, Q, w, JOY.RIGHT, `walking right, ${k} frames`);
    assert.equal(w.heli.faces, 0, 'facing east');
    await assertPicture(vice, Q, w, 'the helicopter facing east');
    await pass(vice, Q, w, 0, 'after the picture');
    for (let k = 1; k <= 80; k++) await pass(vice, Q, w, JOY.DOWN, `walking down, ${k} frames`);
    assert.equal(w.heli.faces, 17, 'facing north or south');
    assert.ok(w.heli.ns[7] & 0x80, 'south');
    let i = 0;
    while (!w.heli.over && i < 200) await pass(vice, Q, w, 0, `stopped, ${++i} frames`);
    assert.ok(w.heli.over, 'over them again');
    assert.equal(w.heli.said, 1, 'said once');
    await assertPicture(vice, Q, w, 'the searchlight followed, facing south');
    await pass(vice, Q, w, 0, 'after the picture');
    // Its chop: the SID's second voice, noise, the gate on for 2 frames of every 4.
    const gates = [];
    for (let k = 1; k <= 8; k++) {
      await pass(vice, Q, w, 0, `chopping, ${k} frames`);
      await vice.runTo(Q['heli.chop_at']);
      const [clock] = await vice.read(Q['pickups.clock'], 1);
      const { A } = await vice.registers();
      assert.equal(A, ((clock & 2) >> 1) | 0x80, `the chop's noise and gate (clock ${clock})`);
      gates.push(A & 1);
    }
    assert.equal(gates.filter((g) => g).length, 4, `the gate on half the time (${gates.join('')})`);
    await pass(vice, Q, w, 0, 'after the chop, back at the start of a frame');
    assert.equal(await missed(vice, Q) - late, 0, 'no frame was late');
  }));

test('coming at heat 5 while out of view, the helicopter lists nothing and takes nothing off the list: the picture is right and no frame is late', () =>
  quietRun(async (vice, w) => {
    await putOnFoot(vice, Q, w, 200, 400, 0); // (in the middle of the city: from 120 pixels off, out of view)
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    const late = await missed(vice, Q);
    await putHeat(vice, Q, w.heat, { level: 5, points: H.LEVELS[5], cool: 60000 });
    let i = 0;
    do await pass(vice, Q, w, 0, `heat 5, the helicopter coming, ${++i} frames`);
    while (!w.heli.shown && i < 300);
    assert.ok(i > 10, `out of view for a while first (${i} frames)`);
    assert.ok(w.heli.shown, 'then in view');
    assert.equal(await missed(vice, Q) - late, 0, 'no frame was late');
    await putHeat(vice, Q, w.heat, { level: 5, points: H.LEVELS[5], cool: 60000 });
    w.heli.gone(); // (gone, as when wasted: police.calm)
    await vice.write(Q['police.hook'], [0x60]);
    for (let k = 1; k <= 3; k++) {
      await pass(vice, Q, w, 0, `coming again, ${k} frames`);
      assert.equal(w.heli.shown, null, 'out of view');
    }
    await assertPicture(vice, Q, w, 'the helicopter coming, out of view');
  }));

test('at heat 5 at the wheel the helicopter comes over the car while the arrow points to the paint shop: each keeps its own working', () =>
  quietRun(async (vice, w) => {
    // (#195: the two once shared zero page, from $e0, and each wrote over the other here.)
    await putCar(vice, Q, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `put there, ${i} frames`);
    const late = await missed(vice, Q);
    await putHeat(vice, Q, w.heat, { level: 5, points: H.LEVELS[5], cool: 60000 });
    let i = 0, from = 0;
    do {
      await pass(vice, Q, w, 0, `heat 5, the helicopter coming, ${++i} frames`);
      assert.ok(w.heli.about, 'it comes');
      if (w.pickups.arrow) from ||= i; // (worked out once a round of the pickups)
      else assert.equal(from, 0, `the arrow to the paint shop stays (${i} frames)`);
    } while (!w.heli.over && i < 300);
    assert.ok(w.heli.over, `over the car (${i} frames)`);
    assert.ok(from && from < 10 && i - from > 20, `the arrow shown from ${from} frames, the helicopter over at ${i}`);
    const arrowIn = async (what) => {
      assert.ok(w.list.some((s) => s.pointer === ARROW_SPRITE) && w.list.some((s) => s.pointer === SIGN_SPRITE),
        `${what}: the arrow and the S are in the list`);
      assert.deepEqual([...(await vice.read(Q.ARROW_FRAME, 63))], [...arrowFrame(w.pickups.arrow.way)],
        `${what}: the arrow's way, ${w.pickups.arrow.way}`);
    };
    assert.equal(w.heli.shown?.length, 3, 'the rotor, the body and the searchlight are in view');
    await arrowIn('overhead');
    await assertPicture(vice, Q, w, 'the helicopter over the car, the arrow to the paint shop');
    await pass(vice, Q, w, 0, 'after the picture');
    // Driving on: both go on with it, the program held to the models every frame.
    for (let k = 1; k <= 60; k++) {
      await pass(vice, Q, w, JOY.UP, `driving, ${k} frames`);
      assert.ok(w.heli.about && w.pickups.arrow, `the helicopter and the arrow, ${k} frames`);
    }
    await arrowIn('driving');
    assert.equal(await missed(vice, Q) - late, 0, 'no frame was late');
  }));

test('at heat 5 driving flat out in circles, the program held to the models every frame: no more late frames than #233 left', () =>
  quietRun(async (vice, w) => {
    // #233: turning flat out with the helicopter about, the pass that writes colour memory can overrun. The
    // worst drive found: from the top of the city heading east, the stick up and right. Main had 70 late frames
    // of these 400; the faster sprite plan and multiply, 59; the helicopter not drifting in colour memory frames,
    // 50; its sprites listed again in them, 39; the car's steering and tyres skipping them, 9. None is the aim.
    await putCar(vice, Q, w, 600, 24, 0);
    await putHeat(vice, Q, w.heat, { level: 5, points: H.LEVELS[5], cool: 60000 });
    for (let i = 1; i <= 60; i++) await pass(vice, Q, w, 0, `heat 5, standing, ${i} frames`);
    assert.ok(w.heli.about, 'the helicopter comes');
    const late = await missed(vice, Q);
    for (let k = 1; k <= 400; k++) await pass(vice, Q, w, JOY.UP | JOY.RIGHT, `in circles, ${k} frames`);
    assert.ok(w.heli.about && w.heat.level === 5, 'still at heat 5 with the helicopter');
    const n = await missed(vice, Q) - late;
    assert.ok(n <= 9, `${n} late frames of 400 (at most 9)`);
  }));

test('below heat 5 the helicopter flies straight on the way it came, facing that way and lighting nobody up, and is gone out of view; at heat 5 again it comes again', () =>
  quietRun(async (vice, w) => {
    await overhead(vice, w);
    await putHeat(vice, Q, w.heat, { level: 4, points: H.LEVELS[4], cool: 60000 });
    let i = 0, seen = 0;
    while (w.heli.about && i < 200) {
      await pass(vice, Q, w, 0, `leaving, ${++i} frames`);
      if (w.heli.shown) {
        assert.equal(w.heli.shown.length, 2, 'the rotor and the body: no searchlight');
        if (++seen === 16) {
          assert.equal(w.heli.faces, 17, 'facing the way it goes');
          assert.equal(!!(w.heli.ns[7] & 0x80), w.heli.fs > 0, 'south if down, north if up');
          await assertPicture(vice, Q, w, 'the helicopter leaving');
        }
      }
    }
    assert.ok(seen >= 16, `seen leaving (${seen} frames)`);
    assert.ok(!w.heli.about, `gone (${i} frames)`);
    await putHeat(vice, Q, w.heat, { level: 5, points: H.LEVELS[5], cool: 60000 });
    await pass(vice, Q, w, 0, 'heat 5 again');
    assert.ok(w.heli.about, 'it comes again');
    assert.equal(w.heli.said, 0, 'to be said again');
  }));

test('wasted with the helicopter overhead, it is gone at once', () =>
  quietRun(async (vice, w) => {
    await overhead(vice, w);
    w.hp = 10;
    await vice.write(Q['status.hp'], [10]);
    w.money = 1234;
    await vice.write(Q['status.money'], bcd(1234));
    await carOnThem(vice, w);
    await pass(vice, Q, w, 0, 'wasted');
    assert.ok(!w.heli.about, 'gone');
    await bannerAndPause(vice, w, 'FLATLINED', 'A PEDESTRIAN. IN THIS ECONOMY?');
    for (let i = 1; i <= 3; i++) await pass(vice, Q, w, 0, `at the hospital, ${i} frames`);
    assert.ok(!w.heli.about, 'and stays gone');
  }));
