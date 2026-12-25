// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the car radio (src/radio.asm) in the game: the real program in VICE, frame by frame, as
// play.mjs's World holds the rest of it.
//
// In a car the radio plays on all three voices; on foot it lets them go and the tune holds; back in a car it goes on.
// While the siren wails, voice 1 is the siren's, and the radio has it back once the siren stops. (radio.test.mjs
// holds it to the model with the helicopter and Big Honk too.)
//
// Each frame the radio's variables must be its model's (tools/radio.mjs's Radio), told what the radio heard of the
// game (the player on foot, the siren, the helicopter), played or held; and the SID's registers (which VICE's
// monitor reads back as written) what the radio means for each voice that no sound of the game's has, the volume 15.
//
// The last test is of time. Flat out with the police after the player, the radio plays from below the city's picture
// as near the bottom interrupt as a frame of it has room for, and is back in the main loop before that interrupt;
// nearer, it holds.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { JOY, ROOT } from './vice.mjs';
import { assemble, withProgram } from './game.mjs';
import { World, pass, putCar, putOnFoot, putTrafficCar } from './play.mjs';
import { H, putHeat } from './heat-model.mjs';
import { BOTTOM, PW, Radio, SKIP, VAR_LIST, VARS, compileRadio } from '../../tools/radio.mjs';
import { parseTune } from '../../tools/tune.mjs';

// ---------- the set-up ----------

const game = assemble('radio-game', { defs: { HONK: 0, SPAWN: 0 } });
const G = game.labels;
const compiled = compileRadio(parseTune(readFileSync(join(ROOT, 'music/neon-mile.txt'), 'utf8')));
const WHITE = 1;
const BLACK_LINE = 216; // (the first line below the city's picture: src/irq.asm)
const SID = 0xd400;
const NAMES = VAR_LIST.map(([name]) => name).filter((name) => name !== 'shift'); // (shift is scratch)

// ---------- a frame of the game and the radio ----------

/** The radio's variables in the program, as `vars` gives the model's. */
async function program(vice) {
  const bytes = await vice.read(G['radio.tick'], VARS);
  const state = {};
  for (const [name, size] of VAR_LIST) {
    const at = G[`radio.${name}`] - G['radio.tick'];
    if (name !== 'shift') state[name] = [...bytes.subarray(at, at + size)];
  }
  return state;
}
const vars = (r) => Object.fromEntries(NAMES.map((name) => [name, [r[name]].flat()]));
const copy = (r) => Object.assign(Object.create(Radio.prototype),
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Array.isArray(v) ? v.slice() : v])));
/** Voice x's seven registers as the radio means them: its envelope and its control register, gated or not. */
const meant = (s, x) => [s.s_flo[x], s.s_fhi[x], PW & 255, PW >> 8, s.s_ctrl[x] & s.gate[x], s.s_ad[x], s.s_sr[x]];
const gates = (sid) => [0, 1, 2].map((x) => sid[7 * x + 4] & 1);

/** What the radio heard of the game at the end of the frame just made: as it is still, at the top of the next. */
async function heard(vice) {
  const [foot] = await vice.read(G['foot.on'], 1), [wail] = await vice.read(G['police.wail'], 1);
  const [tone] = await vice.read(G['police.tone'], 1), [hook] = await vice.read(G['police.hook'], 1);
  return { foot: foot !== 0, busy: [(wail | tone) !== 0, hook === 0x4c, false] };
}

/**
 * A frame of the game (pass), and of the radio in it: its variables the model's, played or held (the model is
 * not told the raster: held is the program's state unchanged); every voice no sound has, as the radio means it.
 */
async function frame(vice, w, r, bits, what) {
  await pass(vice, G, w, bits, what);
  const now = await heard(vice), got = await program(vice);
  const was = copy(r.model);
  r.model.frame(now);
  if (!isDeepStrictEqual(got, vars(r.model)) && isDeepStrictEqual(got, vars(was))) {
    r.model = was; // held
    r.held++;
  }
  r.frames++;
  assert.deepEqual(got, vars(r.model), `the radio ${what} (it heard ${JSON.stringify(now)})`);
  const sid = await vice.read(SID, 25);
  for (let x = 0; x < 3; x++)
    if (!now.busy[x]) assert.deepEqual([...sid.subarray(7 * x, 7 * x + 7)], meant(got, x), `voice ${x + 1}, ${what}`);
  assert.equal(sid[24], 15, `the volume, ${what}`);
  return { now, got, sid };
}

/** Fire pressed now and then until the player is in a car (on 0) or out of it (1), as police.test.mjs's. */
async function inOrOut(vice, w, r, on, what) {
  let i = 0;
  while (w.player.on !== on && i < 60) await frame(vice, w, r, i++ & 1 ? JOY.FIRE : 0, `${what}, ${i} frames`);
  assert.equal(w.player.on, on, what);
}

// ---------- the tests ----------

const run = (body) =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(G.ready);
    const w = new World({ honk: false, traffic: { spawn: false } });
    const r = { model: new Radio(compiled), held: 0, frames: 0 };
    assert.deepEqual(await program(vice), vars(r.model), 'the radio as it starts');
    await frame(vice, w, r, 0, 'first');
    await body(vice, w, r);
    // Standing about with no traffic, the main loop ends long before the bottom interrupt.
    assert.ok(r.held <= r.frames / 20, `held ${r.held} of ${r.frames} frames`);
  });

test('in the game, in a car the radio plays all three voices as it means to; on foot it lets them go and the tune holds; back in, it goes on', () =>
  run(async (vice, w, r) => {
    let on = [0, 0, 0];
    for (let i = 1; i <= 150; i++) {
      const { sid } = await frame(vice, w, r, 0, `in the car, ${i} frames`);
      on = on.map((g, x) => g | gates(sid)[x]);
    }
    assert.deepEqual(on, [1, 1, 1], 'every voice sounded');
    await inOrOut(vice, w, r, 1, 'getting out');
    const { got: out } = await frame(vice, w, r, 0, 'on foot');
    assert.deepEqual(out.gate, [0xfe, 0xfe, 0xfe], 'every voice let go');
    for (let i = 1; i <= 100; i++) {
      const { got, sid } = await frame(vice, w, r, 0, `on foot, ${i} frames`);
      assert.deepEqual(gates(sid), [0, 0, 0], `every voice silent, ${i} frames on foot`);
      assert.deepEqual(got, out, `the tune holds, ${i} frames on foot`);
    }
    await inOrOut(vice, w, r, 0, 'getting back in');
    on = [0, 0, 0];
    for (let i = 1; i <= 150; i++) {
      const { sid } = await frame(vice, w, r, 0, `back in the car, ${i} frames`);
      on = on.map((g, x) => g | gates(sid)[x]);
    }
    assert.deepEqual(on, [1, 1, 1], 'every voice sounded again');
    assert.notDeepEqual(await program(vice), out, 'the tune went on');
  }));

test('in the game, while the siren wails voice 1 is the siren\'s; the radio keeps voices 2 and 3, and has voice 1 back, silent till its next note, once the siren stops', () =>
  run(async (vice, w, r) => {
    // At the wheel of a police car (police.test.mjs's switch): Space switches its siren on, and off.
    await putOnFoot(vice, G, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await frame(vice, w, r, 0, `put there, ${i} frames`);
    const cruiser = await putTrafficCar(vice, G, w, 1, { x: 212, y: 24, dir: 0, cruise: 0, col: WHITE, wreck: 2 });
    cruiser.cop = 1;
    await vice.write(G['police.cop'] + 1, [1]);
    await inOrOut(vice, w, r, 0, 'getting in');
    for (let i = 1; i <= 20; i++) await frame(vice, w, r, 0, `in it, ${i} frames`);
    const lo = await vice.read(G['police.note_lo'], 3), hi = await vice.read(G['police.note_hi'], 3);
    const gate = await vice.read(G['police.gate'], 3);
    await frame(vice, w, r, JOY.SPACE, 'Space down');
    const tones = [];
    for (let i = 1; i <= 80; i++) {
      const { now, got, sid } = await frame(vice, w, r, 0, `the siren on, ${i} frames`);
      const [tone] = await vice.read(G['police.tone'], 1);
      tones.push(tone);
      assert.ok(now.busy[0], `the siren, ${i} frames`);
      assert.equal(got.gate[0], 0xfe, 'the radio\'s own note on voice 1 silent');
      assert.deepEqual([...sid.subarray(0, 7)], [lo[tone], hi[tone], 0, 8, gate[tone], 0, 0xf0], `voice 1 the siren's, ${i} frames`);
    }
    assert.ok(/1+2{17}01{17}2/.test(tones.join('')), `the wail (${tones.join('')})`);
    await frame(vice, w, r, JOY.SPACE, 'Space down again');
    let back = 0;
    for (let i = 1; i <= 150 && !back; i++) {
      const { now, sid } = await frame(vice, w, r, 0, `the siren off, ${i} frames`);
      assert.ok(!now.busy[0], 'the siren off');
      back = gates(sid)[0] && i;
    }
    assert.ok(back > 1, `voice 1 the radio's again: silent, then its next note (after ${back} frames)`);
  }));

test('in the game flat out at heat 5, the radio plays from below the city\'s picture as near the bottom interrupt as a frame of it has room for, and is back in the main loop before it; nearer, it holds', () =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(G.ready);
    const w = new World({ honk: false, traffic: { spawn: false } });
    await pass(vice, G, w, 0, 'first');
    await putCar(vice, G, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, G, w, 0, `put there, ${i} frames`);
    await putHeat(vice, G, w.heat, { level: 5, points: H.LEVELS[5], cool: 60000 });
    for (let i = 0; i < 250; i++) await vice.runTo(G.ready); // (the police come)
    await vice.joystick(JOY.UP);
    let below = 0, held = 0;
    for (let i = 1; i <= 300; i++) {
      // The line the main loop ends on (the radio reads it a few cycles on, so maybe the next), and the one it is
      // back in the main loop on. The tick changes every frame the tune plays.
      await vice.runTo(G['radio.frame']);
      const at = (await vice.registers()).LIN, [tick] = await vice.read(G['radio.tick'], 1);
      await vice.runTo(G.main_loop);
      const back = (await vice.registers()).LIN, [now] = await vice.read(G['radio.tick'], 1);
      if (now === tick) {
        held++;
        assert.ok(at >= BOTTOM - SKIP - 1 && at < BOTTOM, `frame ${i}: held from line ${at}`);
      } else if (at < BOTTOM - 1) {
        assert.ok(at < BOTTOM - SKIP, `frame ${i}: played from line ${at}`);
        assert.ok(back > at && back < BOTTOM, `frame ${i}: played from line ${at}, back on line ${back}`);
        if (at >= BLACK_LINE) below++;
      }
    }
    // (How many frames end in those few lines depends on how long the game's frames take, and a small change in that
    // moves it: 14 of the 300 have been counted, 6 after a pass for size that made them a little quicker, and 4
    // with the jobs. Each such frame is checked above; this only makes sure there are some.)
    assert.ok(below >= 3, `played from below the city's picture in ${below} frames`);
    assert.ok(held >= 50, `held in ${held} frames`);
  }));
