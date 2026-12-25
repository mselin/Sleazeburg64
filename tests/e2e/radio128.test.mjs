// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of Sleazeburg128's car radio (src/dial.asm in RAM bank 0: its keys; src/bank1.asm in bank 1:
// the dial and the tunes) in the game, in x128: the real program, frame by frame, as play.mjs's World holds the
// rest of it.
//
// Each frame the dial, bank 1's variables and the player of the tune it plays must be tools/radio.mjs's model's
// (Radio128), told the keys pressed in a car (R, N, M), the player on foot and the game's sounds (the siren, the
// helicopter, Big Honk); the SID what the radio means for each voice no sound has, the volume 15; and the panel's
// row 3, with no message on it, what the model says: RADIO, the station and the tune, light blue, or the election
// fund, dark grey. frame(), below, does all that, so the tests only say what is pressed and what comes of it.
//
// The keys: x128 has no joystick in port 1 here (vice.mjs start), so a key is held by making its line of the
// keyboard's port B (CIA 1 $dc01) an output, low: the program reads it down whichever row it scans. M and Space
// share a line (row 4 and row 7, bit 4), so Space, for the siren in a police car (police.asm own_switch, in the
// body), is held only until the end of the main loop, where dial.asm's frame reads the keys.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOY, ROOT } from './vice.mjs';
import { COLOUR_RAM, ROWS, assemble, readPanel, withProgram } from './game.mjs';
import { World, missed, pass, putOnFoot, putTrafficCar } from './play.mjs';
import { H, putHeat } from './heat-model.mjs';
import { putHonk } from './honk-model.mjs';
import { KEY, PW, Radio128, VAR_LIST, VARS, parseStations } from '../../tools/radio.mjs';
import { readPng, title128 } from '../../tools/picture.mjs';

// ---------- the builds ----------
// The title picture as c128.test.mjs makes it (this file may run on its own), then two builds of the game: as
// it is, and with no traffic or passers-by appearing by themselves, for the tests that place their own.
writeFileSync(join(ROOT, 'build/title128.bin'),
  title128(readPng(readFileSync(join(ROOT, 'assets/title-sunset.png'))), readFileSync(join(ROOT, 'music/sunset.txt'), 'utf8')).bin);
function build(dir, defs, world) {
  const game = assemble(`${dir}/game`, { defs: { TITLE: 1, C128: 1, ...defs } });
  const file = assemble(`${dir}/sleazeburg128`, {
    source: 'src/c128.asm', include: [`build/e2e/${dir}`], defs: { GAME_FILE: '"game.prg"', GAME_LABELS: '"game.labels.txt"' },
  });
  return { L: game.labels, F: file.labels, prg: file.prg, world };
}
const BUSY = build('radio128', {}, {});
const QUIET = build('radio128-quiet', { SPAWN: 0 }, { traffic: { spawn: false } });

// ---------- what the radio should be ----------

const stations = parseStations(readFileSync(join(ROOT, 'music/stations.txt'), 'utf8'),
  (name) => readFileSync(join(ROOT, 'music', name), 'utf8'));
const SID = 0xd400, VIC_CLOCK = 0xd030, CIA1_PORT_B = 0xdc01, CIA1_DDR_B = 0xdc03;
const TOP_LINE = 40, BAD_LINE = 48; // radio.TOP_LINE (src/dial.asm); the city's first bad line can be on 48
const WHITE = 1, DARK_GREY = 11, LIGHT_BLUE = 14;
const ROW3_COLOURS = COLOUR_RAM + (ROWS + 2) * 40;
const NAMES = VAR_LIST.map(([name]) => name).filter((name) => name !== 'shift'); // (shift is scratch)
const FUND = /^ELECTION FUND: \$\d+ \/ \$25000$/;

const vars = (r) => Object.fromEntries(NAMES.map((name) => [name, [r[name]].flat()]));
/** Voice x's seven registers as the radio means them: its envelope and its control register, gated or not. */
const meant = (s, x) => [s.s_flo[x], s.s_fhi[x], PW & 255, PW >> 8, s.s_ctrl[x] & s.gate[x], s.s_ad[x], s.s_sr[x]];
const gates = (sid) => [0, 1, 2].map((x) => sid[7 * x + 4] & 1);
/** What the panel says for tune n of station s. */
const says = (s, n) => `RADIO ${stations[s].name}: ${stations[s].tunes[n].c.credit.title.toUpperCase()}`;

// ---------- the keys ----------

/** The emulator, but Space (JOY.SPACE) only for the models: frame holds it on the keyboard. */
const noSpace = (vice) => new Proxy(vice, {
  get(target, key) {
    if (key === 'joystick') return (bits) => target.joystick(bits & ~JOY.SPACE);
    const value = target[key];
    return typeof value === 'function' ? value.bind(target) : value;
  },
});

/** Hold the keys (KEY bits) down, or with 0 let go of them all. */
async function hold(vice, keys) {
  if (keys) {
    await vice.write(CIA1_PORT_B, [~keys & 0xff]);
    await vice.write(CIA1_DDR_B, [keys]);
  } else {
    await vice.write(CIA1_DDR_B, [0]);
    await vice.write(CIA1_PORT_B, [0xff]);
  }
}

// ---------- what the radio is ----------

/**
 * The dial in bank 1 (src/bank1.asm's dial: station, tune, off, now) and the keys in bank 0 (src/dial.asm: off as
 * bank 1 last said, for idle; keys, request), as the model's dial looks with the keys down as the program last
 * read them.
 */
async function readDial(vice, { L, F }) {
  const d = await vice.read(F['dial.station'], 3, 'ram01');
  const now = await vice.read(F['dial.now'], stations.length, 'ram01');
  const b = await vice.read(L['radio.off'], 3);
  return { station: d[0], tune: d[1], off: d[2], now: [...now], said: b[0], keys: b[1], request: b[2] };
}
const dialState = (d, keys) => ({ station: d.station, tune: d.tune, off: d.off, now: d.now, said: d.off, keys, request: 0 });

/** Bank 1's variables (src/bank1.asm: flags, current, playing, count, ended). */
async function readBank1(vice, F) {
  const b = await vice.read(F['tunes.flags'], 6, 'ram01');
  return { flags: b[0], current: b[1], playing: b[2], count: b.readUInt16LE(3), ended: b[5] };
}
const bank1State = (b) => ({ flags: b.flags, current: b.current, playing: b.playing, count: b.count, ended: b.ended });

/** The variables of tune n's player in bank 1, as `vars` gives the model's. */
async function readPlayer(vice, F, n) {
  const from = F[`tunes.tune${n}.tick`], bytes = await vice.read(from, VARS, 'ram01'), state = {};
  for (const name of NAMES) {
    const at = F[`tunes.tune${n}.${name}`] - from;
    state[name] = [...bytes.subarray(at, at + VAR_LIST.find(([v]) => v === name)[1])];
  }
  return state;
}

/** What the radio heard of the game in the bottom interrupt just gone: as it is still, at the top of the pass. */
async function heard(vice, L) {
  const [foot] = await vice.read(L['foot.on'], 1), [wail] = await vice.read(L['police.wail'], 1);
  const [tone] = await vice.read(L['police.tone'], 1), [hook] = await vice.read(L['police.hook'], 1);
  const [flap] = await vice.read(L['honk.flap'], 1);
  return { foot: foot !== 0, busy: [(wail | tone) !== 0, hook === 0x4c, flap !== 0] };
}

// ---------- a frame of the game and the radio ----------

/**
 * A pass of the game (pass) and of the radio in it, with `keys` held through it (or Space, only until the keys
 * are read). Every bottom interrupt since the last is a frame of the model's (the keys pressed in the last, the
 * one after the main loop read them); then the dial, bank 1, the tune's player and the SID are the model's, and
 * row 3 of the panel, when it has no message and is not due to be drawn again. Returns what it found.
 */
async function frame(vice, t, bits, what, { keys = 0, space = false, time = false } = {}) {
  const { L, F, m } = t;
  if (space) {
    await vice.joystick(bits);
    await hold(vice, KEY.M);
    await vice.runTo(L['radio.frame']);
    await hold(vice, 0);
  } else if (keys) await hold(vice, keys);
  let line;
  if (time) {
    // Where the bottom interrupt ends, the radio played: still in the border, before radio.top's line, and at
    // 2 MHz for the main loop to go on at (#207).
    await vice.joystick(bits);
    await vice.runTo(L['frame.shown']);
    line = (await vice.registers()).LIN;
    assert.ok(line >= 250 || line < TOP_LINE, `the radio ends in the border, at line ${line}, ${what}`);
    assert.equal((await vice.read(VIC_CLOCK))[0] & 1, 1, `2 MHz on, ${what}`);
  }
  if (space) await pass(noSpace(vice), L, t.w, bits | JOY.SPACE, what);
  else await pass(vice, L, t.w, bits, what);
  if (keys) await hold(vice, 0);
  const now = await heard(vice, L);
  const count = (await vice.read(L['frame.count'], 2)).readUInt16LE(0), late = await missed(vice, L);
  const n = (count - t.count) & 0xffff;
  assert.ok(n >= 1, `a frame shown, ${what}`);
  assert.equal(late - t.missed, n - 1, `the frames shown again, ${what}`);
  [t.count, t.missed] = [count, late];
  let pressed = 0;
  if (!now.foot) {
    pressed = keys & ~t.keys;
    t.keys = keys;
  }
  for (let i = 1; i < n; i++) m.frame(now);
  m.frame({ keys: pressed, ...now });
  const d = m.dial, b = m.bank1;
  // The main loop at 1 MHz on the picture's lines (radio.top, before the first bad line, to the bottom interrupt),
  // and at 2 MHz in the border above them (#207).
  const { LIN } = await vice.registers(), fast = (await vice.read(VIC_CLOCK))[0] & 1;
  if (LIN >= BAD_LINE && LIN < 250) assert.equal(fast, 0, `1 MHz in the main loop on line ${LIN}, ${what}`);
  else if (LIN < TOP_LINE) assert.equal(fast, 1, `2 MHz in the main loop on line ${LIN}, ${what}`);
  assert.deepEqual(await readDial(vice, t), dialState(d, t.keys), `the dial, ${what} (it heard ${JSON.stringify(now)})`);
  assert.deepEqual(await readBank1(vice, F), bank1State(b), `bank 1, ${what} (it heard ${JSON.stringify(now)})`);
  const got = await readPlayer(vice, F, b.playing);
  assert.deepEqual(got, vars(b.player), `tune ${b.playing}'s player, ${what}`);
  const sid = await vice.read(SID, 25);
  for (let x = 0; x < 3; x++)
    if (!now.busy[x]) assert.deepEqual([...sid.subarray(7 * x, 7 * x + 7)], meant(got, x), `voice ${x + 1}, ${what}`);
  assert.equal(sid[24], 15, `the volume, ${what}`);
  // Row 3: with no message and nothing changed since it was drawn, what the dial says; once its colour is in, that.
  // (The radio's words are bank 1's, in the bottom interrupt after idle has asked: radio.draw.)
  const left = await vice.read(L['status.left'], 2), [redraw] = await vice.read(L['status.redraw3'], 1);
  const [draw] = await vice.read(L['radio.draw'], 1);
  let row = null;
  if (!left[0] && !left[1] && !redraw && !draw) {
    const want = d.panel(now.foot);
    row = (await readPanel(vice))[2];
    if (want) assert.equal(row, want, `row 3, ${what}`);
    else assert.match(row, FUND, `row 3, ${what}`);
    const [due] = await vice.read(L['status.ink_due'], 1);
    if (!due) {
      const ink = [...(await vice.read(ROW3_COLOURS, 40))].map((c) => c & 15);
      assert.deepEqual(ink, Array(40).fill(want ? LIGHT_BLUE : DARK_GREY), `row 3's colour, ${what}`);
    } else row = null;
  }
  return { now, got, sid, row, line };
}

/**
 * Frames with nothing pressed until row 3 shows (and in its colour) what the dial says; gives that. A message
 * on row 3 (the game starts with a tip) has its time first: status.left frames.
 */
async function shows(vice, t, bits, what) {
  const most = (await vice.read(t.L['status.left'], 2)).readUInt16LE(0) + 10;
  for (let i = 1; i <= most; i++) {
    const { row } = await frame(vice, t, bits, `${what}, ${i} frames`);
    if (row !== null) return row;
  }
  assert.fail(`row 3 never settled, ${what}`);
}

/** Frames with nothing pressed, n of them: which voices sounded, and the frames each was the radio's. */
async function play(vice, t, n, what, bits = 0) {
  let on = [0, 0, 0];
  for (let i = 1; i <= n; i++) {
    const { now, sid } = await frame(vice, t, typeof bits === 'function' ? bits(i) : bits, `${what}, ${i} frames`);
    on = on.map((g, x) => g | (now.busy[x] ? 0 : gates(sid)[x]));
  }
  return on;
}

/** Fire pressed now and then until the player is in a car (on 0) or out of it (1), as police.test.mjs's. */
async function inOrOut(vice, t, on, what) {
  let i = 0;
  while (t.w.player.on !== on && i < 60) await frame(vice, t, i++ & 1 ? JOY.FIRE : 0, `${what}, ${i} frames`);
  assert.equal(t.w.player.on, on, what);
}

/**
 * The game from the title page to its first pass, the model caught up with the frames the radio has played
 * since it started (in the car, nothing heard, no keys), and the radio as the model's.
 */
const run = (build, body) =>
  withProgram(build.prg, async (vice) => {
    const { L, F } = build;
    await vice.runTo(L['title_page.frame_up']); // fire seen let go (src/title-page.asm), so a press starts
    await vice.joystick(JOY.FIRE);
    await vice.runTo(L.ready);
    const t = { L, F, w: new World(build.world), m: new Radio128(stations), keys: 0 };
    t.count = (await vice.read(L['frame.count'], 2)).readUInt16LE(0);
    t.missed = await missed(vice, L);
    const now = await heard(vice, L);
    assert.deepEqual(now, { foot: false, busy: [false, false, false] }, 'in the car, nothing heard');
    for (let i = 0; i < t.count; i++) t.m.frame(now);
    assert.deepEqual(await readDial(vice, build), dialState(t.m.dial, 0), 'the dial as it starts');
    assert.deepEqual(await readBank1(vice, F), bank1State(t.m.bank1), `bank 1 after ${t.count} frames`);
    if (t.count) assert.deepEqual(await readPlayer(vice, F, 0), vars(t.m.bank1.player), `the first tune after ${t.count} frames`);
    else assert.equal(t.m.bank1.current, 0xff, 'no tune before the first frame'); // (the 'first' frame checks it)
    const late = t.missed;
    await frame(vice, t, 0, 'first');
    await body(vice, t);
    return late;
  }, { machine: 'c128' });

// ---------- the tests ----------

test('in a car the panel says RADIO, the station and its tune in light blue; R, N and M turn the dial as the browser game\'s; it plays at 2 MHz in the border, and no frame is late on a drive', () =>
  run(BUSY, async (vice, t) => {
    const late = t.missed;
    assert.equal(await shows(vice, t, 0, 'at the start'), says(0, 0));
    // A drive through the traffic (as c128.test.mjs's), every voice sounding, none of it late.
    const drove = await play(vice, t, 100, 'driving', (i) => (i < 60 ? JOY.UP : JOY.UP | JOY.RIGHT));
    assert.ok(Math.abs(t.w.car.vx) + Math.abs(t.w.car.vy) > 0, 'the car moved');
    assert.deepEqual(drove, [1, 1, 1], 'every voice sounded');
    assert.equal(t.missed, late, 'no frame late');
    // Stopping, then the keys, one at a time (a frame each, then let go).
    await play(vice, t, 60, 'stopping', JOY.DOWN);
    const turn = async (keys, what, s, n) => {
      const { line } = await frame(vice, t, 0, what, { keys, time: true });
      assert.ok(line !== undefined);
      assert.equal(await shows(vice, t, 0, what), says(s, n), what);
      assert.deepEqual([t.m.dial.station, t.m.dial.tune], [s, t.m.dial.first[s] + n], what);
      assert.equal(t.m.bank1.current, t.m.dial.tune, `${what}: playing`);
    };
    await turn(KEY.N, 'N, the next tune', 0, 1);
    assert.deepEqual(await play(vice, t, 150, 'HARBOUR LIGHTS'), [1, 1, 1], 'every voice sounded');
    await turn(KEY.R, 'R, the next station', 1, 0);
    assert.deepEqual(await play(vice, t, 150, 'BACKHANDER BOOGIE'), [1, 1, 1], 'every voice sounded');
    await turn(KEY.R, 'R again', 2, 0);
    assert.deepEqual(await play(vice, t, 150, 'ELECTION NIGHT'), [1, 1, 1], 'every voice sounded');
    await turn(KEY.R, 'R, round to the first station, which remembers its tune', 0, 1);
    await turn(KEY.N, 'N, round to the station\'s first tune', 0, 0);
    // A key held down is pressed once; two at once go as the browser game's (R, then N).
    for (let i = 1; i <= 5; i++) await frame(vice, t, 0, `N held, ${i} frames`, { keys: KEY.N });
    assert.equal(await shows(vice, t, 0, 'N held'), says(0, 1));
    await turn(KEY.R | KEY.N, 'R and N together', 1, 0);
    // M: the music off. The tune holds and lets its voices go, the panel shows the election fund; R still turns the
    // dial, silently; M again, and the station's tune plays.
    await frame(vice, t, 0, 'M, off', { keys: KEY.M });
    assert.match(await shows(vice, t, 0, 'off'), FUND);
    const { got: off } = await frame(vice, t, 0, 'off');
    assert.deepEqual(off.gate, [0xfe, 0xfe, 0xfe], 'every voice let go');
    const count = t.m.bank1.count;
    for (let i = 1; i <= 50; i++) {
      const { got, sid } = await frame(vice, t, 0, `off, ${i} frames`);
      assert.deepEqual(gates(sid), [0, 0, 0], `every voice silent, ${i} frames off`);
      assert.deepEqual(got, off, `the tune holds, ${i} frames off`);
    }
    assert.equal(t.m.bank1.count, count, 'and its length');
    await frame(vice, t, 0, 'R, off', { keys: KEY.R });
    assert.match(await shows(vice, t, 0, 'R, off'), FUND);
    assert.deepEqual(await play(vice, t, 20, 'R, off'), [0, 0, 0], 'silent');
    await turn(KEY.M, 'M, on again', 2, 0);
    assert.deepEqual(await play(vice, t, 150, 'on again'), [1, 1, 1], 'every voice sounded');
    assert.equal(t.missed, late, 'no frame late');
  }));

test('a tune that has played its length goes on to its station\'s next, round to the first; the panel follows', () =>
  run(QUIET, async (vice, t) => {
    const { F } = t;
    for (const [s, next] of [[0, 1], [0, 0], [1, 0]]) {
      if (t.m.dial.station !== s) await frame(vice, t, 0, `R to station ${s}`, { keys: KEY.R });
      await play(vice, t, 5, `station ${s}`);
      t.m.bank1.count = 4; // (bank 1's count is a .word: src/bank1.asm)
      await vice.write(F['tunes.count'], [4, 0], 'ram01');
      const was = t.m.bank1.current;
      let i = 0;
      while (t.m.bank1.current === was && i < 10) await frame(vice, t, 0, `the end of tune ${was}, ${++i} frames`);
      assert.equal(i, 4, 'ended when its length was out');
      assert.equal(t.m.bank1.ended, 1, 'ended');
      assert.equal(t.m.dial.tune, t.m.dial.first[s] + next, 'the next tune');
      await frame(vice, t, 0, `tune ${t.m.dial.tune} from its start`);
      assert.equal(t.m.bank1.count, stations[s].tunes[next].length - 0, 'its whole length (the first frame held)');
      assert.equal(await shows(vice, t, 0, `after tune ${was}`), says(s, next));
    }
  }));

test('on foot the tune holds and lets its voices go, the keys do nothing and the panel shows the election fund; back in, it goes on', () =>
  run(QUIET, async (vice, t) => {
    await play(vice, t, 30, 'in the car');
    await inOrOut(vice, t, 1, 'getting out');
    const dial = await readDial(vice, t);
    const { got: out } = await frame(vice, t, 0, 'on foot');
    assert.deepEqual(out.gate, [0xfe, 0xfe, 0xfe], 'every voice let go');
    const keys = [KEY.N, 0, KEY.R, 0, KEY.M, 0, KEY.R | KEY.N | KEY.M, 0];
    for (let i = 1; i <= 80; i++) {
      const { got, sid } = await frame(vice, t, 0, `on foot, ${i} frames`, { keys: keys[i % keys.length] });
      assert.deepEqual(gates(sid), [0, 0, 0], `every voice silent, ${i} frames on foot`);
      assert.deepEqual(got, out, `the tune holds, ${i} frames on foot`);
    }
    assert.deepEqual(await readDial(vice, t), dial, 'the keys did nothing');
    assert.match(await shows(vice, t, 0, 'on foot'), FUND);
    await inOrOut(vice, t, 0, 'getting back in');
    assert.equal(await shows(vice, t, 0, 'back in'), says(0, 0));
    assert.deepEqual(await play(vice, t, 150, 'back in the car'), [1, 1, 1], 'every voice sounded again');
    assert.notDeepEqual(await readPlayer(vice, t.F, 0), out, 'the tune went on');
  }));

test('the game\'s sounds have their voices: the siren 1, the helicopter 2, Big Honk 3; the radio keeps the others, and has each back once it stops', () =>
  run(QUIET, async (vice, t) => {
    const { L, w } = t;
    const busyFor = async (x, n, what) => {
      let frames = 0, on = [0, 0, 0];
      for (let i = 1; i <= n; i++) {
        const { now, sid } = await frame(vice, t, 0, `${what}, ${i} frames`);
        if (now.busy[x]) frames++;
        on = on.map((g, v) => g | (now.busy[v] ? 0 : gates(sid)[v]));
      }
      return { frames, on };
    };
    const back = async (x, what) => {
      let i = 0;
      while (t.m.bank1.flags & [2, 4, 8][x] && i < 300) await frame(vice, t, 0, `${what}, ${++i} frames`);
      assert.ok(!(t.m.bank1.flags & [2, 4, 8][x]), `${what}: voice ${x + 1} the radio's again`);
      let sounded = 0;
      for (let j = 1; j <= 150 && !sounded; j++) sounded = gates((await frame(vice, t, 0, `${what}, then ${j} frames`)).sid)[x];
      assert.ok(sounded, `${what}: the radio sounds voice ${x + 1} again`);
    };
    // Big Honk flapping (honk.asm's honk; wherever he is): voice 3 his.
    await putHonk(vice, L, w.honk, { flap: 40 });
    const honk = await busyFor(2, 30, 'Big Honk flapping');
    assert.ok(honk.frames >= 20, `voice 3 Big Honk's (${honk.frames} frames)`);
    assert.deepEqual(honk.on.slice(0, 2), [1, 1], 'the radio played voices 1 and 2');
    await back(2, 'Big Honk still');
    // The helicopter at heat 5 (police.asm's hook, heli.asm): voice 2 its; at heat 0 it goes.
    await putHeat(vice, L, w.heat, { level: 5, points: H.LEVELS[5], cool: 60000 });
    const heli = await busyFor(1, 60, 'heat 5');
    assert.ok(heli.frames >= 50, `voice 2 the helicopter's (${heli.frames} frames)`);
    assert.deepEqual([heli.on[0], heli.on[2]], [1, 1], 'the radio played voices 1 and 3');
    await putHeat(vice, L, w.heat, { level: 0, points: 0, cool: 0 });
    await back(1, 'heat 0');
    // At the wheel of a police car (as radio-game.test.mjs's): Space switches its siren on, and off.
    await putOnFoot(vice, L, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await frame(vice, t, 0, `put there, ${i} frames`);
    const cruiser = await putTrafficCar(vice, L, w, 1, { x: 212, y: 24, dir: 0, cruise: 0, col: WHITE, wreck: 2 });
    cruiser.cop = 1;
    await vice.write(L['police.cop'] + 1, [1]);
    await inOrOut(vice, t, 0, 'getting in');
    await play(vice, t, 20, 'in it');
    await frame(vice, t, 0, 'Space down', { space: true });
    const siren = await busyFor(0, 80, 'the siren on');
    assert.equal(siren.frames, 80, 'voice 1 the siren\'s');
    assert.deepEqual(siren.on.slice(1), [1, 1], 'the radio played voices 2 and 3');
    await frame(vice, t, 0, 'Space down again', { space: true });
    await back(0, 'the siren off');
  }));
