// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of Sleazeburg128 (src/c128.asm, the game built with C128=1 behind it), in x128, VICE's
// Commodore 128 in C128 mode.
//
// The program file and the disk it is published on, the title picture pixel by pixel, the machine left in C128 mode,
// and fire starting the game in RAM bank 0 with the I/O area in; then the title page's difficulty, and the two speeds
// the game runs at. The rest of the game is the C64's, held to its models by the other tests; what differs is where
// things sit in memory (docs/NOTES.md, "Sleazeburg128"). What only the C128 has is tested in files of its own:
// radio128, riders128, assist128 and cams128.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOY, ROOT } from './vice.mjs';
import { assemble, readPanel, withProgram } from './game.mjs';
import { HURT, WAKE_CAR, World, pass, putCar, putTrafficCar } from './play.mjs';
import { putPerson } from './people-model.mjs';
import { everyText } from './texts.mjs';
import { HEIGHT, LINE_ROW, PALETTE, WIDTH, readPng, title128, writePng } from '../../tools/picture.mjs';
import { region } from '../../tools/pack.mjs';
import { bitunpack } from '../../tools/bitpack.mjs';

// ---------- the set-up ----------
// The picture as the build makes it (Makefile): 128 on the plaque, classic's line on top, laid out for
// Sleazeburg128 with the top row's other two after it, made afresh here.
const made = title128(readPng(readFileSync(join(ROOT, 'assets/title-sunset.png'))), readFileSync(join(ROOT, 'music/sunset.txt'), 'utf8'));
const { picture } = made;
writeFileSync(join(ROOT, 'build/title128.bin'), made.bin);

const game = assemble('c128/game', { defs: { TITLE: 1, C128: 1, WAKE: 1 } }); // (as the Makefile builds it)
const L = game.labels;
const file = assemble('c128/sleazeburg128', {
  source: 'src/c128.asm', include: ['build/e2e/c128'], defs: { GAME_FILE: '"game.prg"', GAME_LABELS: '"game.labels.txt"' },
});

const FIRST = 51, LEFT = 24; // the screen's first line and pixel (vice.mjs's display)
const MMU_CR = 0xff00, MMU_MCR = 0xd505, MMU_RCR = 0xd506;
const BITMAP = 0xc000, PIC_SCREEN = 0xe000; // the title picture's (src/title-page.asm)
const CIA1_PORT_B = 0xdc01, CIA1_DDR_B = 0xdc03, D_ROW = 0x04; // D: the keyboard's column 2 (port A), row 2 (port B)
const VIC_CLOCK = 0xd030; // the C128's 2 MHz, bit 0
const TOP_LINE = 40, BAD_LINE = 48; // radio.TOP_LINE (src/dial.asm); the city's first bad line can be on 48
const RIDER_COL = 0xff; // people.RIDER_COL: the riders' colour, zero page
const SKATER = 15, SCOOTER = 13, SKATE_SPEED = 235, SCOOT_SPEED = 255; // src/people.asm
const LINE_TIME = 20, CREDIT_TIME = 16; // blinks of 25 frames: 10 and 8 seconds
const skaters = () => readFileSync(join(ROOT, 'build/skaters.bin')), scooters = () => readFileSync(join(ROOT, 'build/scooters.bin'));

/** From the title page into the game, fire still held. */
async function toTheGame(vice) {
  await vice.runTo(L['title_page.frame_up']); // fire seen let go (src/title-page.asm), so a press starts
  await vice.joystick(JOY.FIRE);
  await vice.runTo(L.ready);
}

/** From the start at the hospital, east to the car beside it, and in (pass compares the player and the car). */
async function intoTheCar(vice, w) {
  let i = 0;
  while (w.player.reach(w.traffic) < 0 && i < 60) await pass(vice, L, w, JOY.RIGHT, `to the car, ${++i} frames`);
  await pass(vice, L, w, 0, 'at the car');
  await pass(vice, L, w, JOY.FIRE, 'fire: in');
  assert.equal(w.player.on, 0, `in the car (${i} frames to it)`);
}

/** Pixels of the picture shown wrong, its text lit or not (as in title-page.test.mjs). */
async function wrong(vice) {
  const d = await vice.display(), out = [];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const want = picture.shown[y * WIDTH + x];
      for (const half of [0, 1]) {
        const got = d.at(LEFT + 2 * x + half, FIRST + y);
        if (got !== want && !(got === 0 && y >= 24 * 8)) out.push(`x ${2 * x + half} line ${y}: colour ${got}, not ${want}`);
      }
    }
  }
  return out.length ? [`${out.length} pixels wrong`, ...out.slice(0, 5)] : [];
}

/** What is on the screen, border and all (384 x 272), as a PNG at `file` in build/ (the page shows them). */
async function screenshot(vice, file) {
  const d = await vice.display(), w = 384, h = 272, rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgb.set(PALETTE[d.at(LEFT - 32 + x, FIRST - 35 + y) & 15], (y * w + x) * 3);
  writeFileSync(join(ROOT, 'build', file), writePng(w, h, rgb));
}

/** Run on `n` lines of the title page, then on to the top border, where VICE holds the whole frame before. */
async function frames(vice, n) {
  for (let i = 0; i < n; i++) await vice.runTo(L['title_page.each_frame']);
  do await vice.runTo(L['title_page.each_frame']);
  while ((await vice.registers()).LIN > 40);
}

/**
 * Hold D for `reads` of the title page's keyboard (its row's line made an output, low, as radio128.test.mjs holds
 * keys: read low whichever column is scanned), then let it go and run on to its next read.
 */
async function pressD(vice, reads = 1) {
  await vice.write(CIA1_PORT_B, [~D_ROW & 0xff]);
  await vice.write(CIA1_DDR_B, [D_ROW]);
  for (let i = 0; i < reads; i++) await vice.runTo(L['title_page.got_keys']);
  await vice.runTo(L['title_page.each_frame']);
  await vice.write(CIA1_DDR_B, [0]);
  await vice.write(CIA1_PORT_B, [0xff]);
  await vice.runTo(L['title_page.got_keys']);
}

/** The difficulty, the riders and the top row as the title page has them. */
async function title(vice) {
  return {
    difficulty: (await vice.read(L['title_page.difficulty']))[0],
    colour: (await vice.read(RIDER_COL))[0],
    speed: (await vice.read(L['people.rider_spd']))[0],
    frames: await vice.read(L.RIDER_FRAMES, 5 * 64),
    others: await vice.read(L['title_page.others'], 5 * 64),
    showing: (await vice.read(L['title_page.showing']))[0],
    left: (await vice.read(L['title_page.row_left']))[0],
    row: await vice.read(BITMAP + LINE_ROW * 320, 320),
    inks: [...(await vice.read(PIC_SCREEN + LINE_ROW * 40, 40))],
  };
}

/** What `title` should say: on difficulty `d`, the top row `shown` (0 its line, 1 the credit). */
function expected(d, shown) {
  const n = shown ? 2 : d;
  return {
    difficulty: d, colour: [SKATER, SCOOTER][d], speed: [SKATE_SPEED, SCOOT_SPEED][d],
    frames: [skaters, scooters][d](), others: [scooters, skaters][d](),
    showing: shown, left: shown ? CREDIT_TIME : LINE_TIME,
    row: made.rows[n], inks: Array(40).fill([12, 7, 15][n] << 4),
  };
}

// ---------- the files ----------

test('the program file: a BASIC 7 line at $1c01, ending before the MMU at $ff00', () => {
  const at = file.bytes.readUInt16LE(0);
  assert.equal(at, 0x1c01, 'loads where BASIC 7 programs go');
  assert.ok(at + file.bytes.length - 2 <= MMU_CR, `ends at $${(at + file.bytes.length - 2).toString(16)}`);
  assert.equal(file.bytes[2 + 4], 0x9e, 'SYS');
});

// RAM bank 1's part is carried packed (tools/build-c128.sh, tools/bitpack.mjs) and unpacked in RAM bank 1 by
// to_bank1: the packed stream is what the program file has from bank1_image, and unpacks to the build that was
// packed.
test('RAM bank 1\'s part: carried packed, it unpacks to what runs there', () => {
  const F = file.labels, size = F.bank1_top - F.BANK1_AT;
  const packed = region(file.bytes, F.bank1_image, F.bank1_end);
  assert.ok(Buffer.from(bitunpack(packed)).equals(region(file.unpacked, F.BANK1_AT, F.bank1_top)), 'unpacks to the build that was packed');
  assert.ok(packed.length < size, `${packed.length} bytes for ${size}`);
  assert.equal(F.PACK_BANK1, 0xd000 - F.BANK1_PAGES * 256, 'copied to the top of RAM bank 1, under I/O');
  assert.ok(F.bank1_top <= F.PACK_BANK1, 'unpacked clear of the packed copy');
});

// The disk as the page publishes it (Makefile), started as an emulator starts a disk image it is given: the play
// page's (site/c128/play.html), VICE's C128 in EmulatorJS, autostarts it. (Here VICE's virtual drive, as no drive
// ROM is here; the page's has a 1571.)
test('the disk, autostarted: its one file is the program, and it starts the title picture in C128 mode', () => {
  execFileSync('make', ['--quiet', 'build/sleazeburg128.d64'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  const list = execFileSync('c1541', ['-attach', 'build/sleazeburg128.d64', '-list'], { cwd: ROOT, encoding: 'latin1' });
  assert.equal(list.match(/ prg/g)?.length, 1, 'one program');
  const out = join(ROOT, 'build/e2e/c128/from-disk.prg');
  execFileSync('c1541', ['-silent', '-attach', 'build/sleazeburg128.d64', '-read', 'sleazeburg 128', out], { cwd: ROOT, stdio: 'ignore' });
  assert.ok(readFileSync(out).equals(file.bytes), 'the program, as built here');
  return withProgram('build/sleazeburg128.d64', async (vice) => {
    await vice.runTo(L['title_page.each_frame']);
    await frames(vice, 3 * 312);
    assert.deepEqual(await wrong(vice), [], 'the picture');
    assert.equal((await vice.read(MMU_MCR))[0] & 0x40, 0, 'in C128 mode');
  }, { machine: 'c128', extra: ['+drive8truedrive', '-virtualdev8'] });
});

// ---------- from the title picture into the game ----------

test('Sleazeburg128 in C128 mode: the title picture, then fire starts the game in RAM bank 0 with I/O in', () =>
  withProgram(file.prg, async (vice) => {
    // The mover (src/c128.asm): the game at $0801, all of it (its end in the file is under the I/O area), and
    // started with I/O in.
    await vice.runTo(L.start);
    assert.ok((await vice.read(0x0801, game.bytes.length - 2, 'ram00')).equals(game.bytes.subarray(2)), 'the game, copied whole to $0801');
    assert.equal((await vice.read(MMU_CR))[0], 0x3e, 'started in RAM bank 0 with I/O at $d000');
    await vice.runTo(L['title_page.each_frame']);
    await frames(vice, 3 * 312);
    assert.deepEqual(await wrong(vice), [], 'the picture');
    await screenshot(vice, 'screenshot-c128-title.png');
    await vice.joystick(JOY.FIRE);
    await vice.runTo(L.ready);
    // From here as the C64's: the program held to the models (play.mjs) frame by frame; on classic, the GAGGLE
    // cameras' characters the pavement (cams-model.mjs). As every game starts (mselin/Sleazeburg64#228): on foot
    // outside St. Invoice hospital, the car beside it, with no driver assistance.
    const w = new World({ cams: { F: file.labels, modern: false }, wake: true });
    await pass(vice, L, w, 0, 'first');
    assert.deepEqual([w.player.on, w.player.x >> 8, w.player.y >> 8], [1, ...HURT.HOSPITAL], 'on foot at the hospital');
    assert.deepEqual([w.car.px, w.car.py, w.traffic.assist[w.traffic.n - 1]], [...WAKE_CAR.at, 0], 'the car beside it');
    assert.equal((await readPanel(vice))[2], 'YOU WAKE UP OUTSIDE ST. INVOICE HOSPITAL', 'the first message');
    assert.equal((await vice.read(MMU_CR))[0], 0x3e, 'RAM bank 0 everywhere, I/O at $d000');
    assert.equal((await vice.read(MMU_MCR))[0] & 0x40, 0, 'still in C128 mode');
    // The car radio's code in RAM bank 1 as the file has it (its variables and tunes change as it plays). Bank 1
    // has no vectors of its own: 8K of common RAM at the bottom and the top (src/c128.asm), so its NMI is RAM
    // bank 0's, the game's rti in the common bottom.
    const F = file.labels, code = F['tunes.flags'] - F.BANK1_AT;
    assert.equal(F.BANK1_AT, L['radio.bridge'] + 3, "the bridge's other half");
    const got = await vice.read(F.BANK1_AT, code, 'ram01'), want = Buffer.from(region(file.unpacked, F.BANK1_AT, F.BANK1_AT + code));
    const tunes = Object.keys(F).filter((k) => /^tunes\.tune\d+$/.test(k)).length;
    assert.ok(tunes > 0, 'tunes');
    for (const [call, kind] of [['tunes.call_reset', 'reset'], ['tunes.call_play', 'play']]) {
      const at = F[call] + 1 - F.BANK1_AT, to = got.readUInt16LE(at); // (self-modified: a tune's, once it has played)
      assert.equal(want.readUInt16LE(at), 0xffff);
      assert.ok(to === 0xffff || [...Array(tunes).keys()].some((t) => F[`tunes.tune${t}.${kind}`] === to),
        `${call} calls a tune's ${kind}, not $${to.toString(16)}`);
      want.writeUInt16LE(to, at);
    }
    assert.deepEqual(got, want, 'the car radio in RAM bank 1');
    assert.equal((await vice.read(MMU_RCR))[0], 0x0e, '8K common RAM at the bottom and the top, the video chip in bank 0');
    assert.equal((await vice.read(0xfffa, 2, 'ram00')).readUInt16LE(0), L.ignore, "RESTORE's NMI vector");
    assert.ok(L.ignore >= 0x1000 && L.ignore < 0x2000, 'in the common bottom 8K, not in the 4K at $0000');
    assert.equal((await vice.read(L.ignore, 1, 'ram00'))[0], 0x40, 'an rti');
    assert.equal((await readPanel(vice))[0], '$000000 HEAT ***** HP?????          FIST', 'the game, running, on foot');
    await intoTheCar(vice, w);
    for (let i = 1; i <= 100; i++) await pass(vice, L, w, i < 60 ? JOY.UP : JOY.UP | JOY.RIGHT, `driving, frame ${i}`);
    assert.ok(Math.abs(w.car.vx) + Math.abs(w.car.vy) > 0, 'the car moved');
    assert.equal((await readPanel(vice))[0], '$000000 HEAT ***** HP????? CAR???   FIST', 'in the car');
    await screenshot(vice, 'screenshot-c128.png');
  }, { machine: 'c128' }));

// ---------- the difficulty ----------
// The difficulty (specs/design.md in mselin/gta-c64, "Difficulty"): CLASSIC where a visit starts, D on the title
// page turns it, and the top row takes turns, its line for 10 seconds and the tune's credit for 8.
test('Sleazeburg128\'s title page: D turns CLASSIC and MODERN, its line on the top row, modern\'s riders on scooters', () =>
  withProgram(file.prg, async (vice) => {
    await vice.runTo(L['title_page.got_keys']);
    const start = await title(vice), want = expected(0, 0);
    assert.deepEqual({ ...start, inks: undefined, left: undefined }, { ...want, inks: undefined, left: undefined }, 'classic, to start');
    assert.deepEqual(start.inks, [...made.picture.koala.subarray(8000 + LINE_ROW * 40, 8000 + LINE_ROW * 40 + 40)], "the picture's");
    assert.ok(start.left > 0 && start.left <= LINE_TIME);

    await pressD(vice, 3);
    assert.deepEqual(await title(vice), expected(1, 0), 'modern, once for a press held for three frames');
    await frames(vice, 1);
    await screenshot(vice, 'screenshot-c128-modern.png');
    await pressD(vice);
    assert.deepEqual(await title(vice), expected(0, 0), 'classic again');
    await pressD(vice);
    assert.deepEqual(await title(vice), expected(1, 0), 'modern again');

    // The line's turn over (shortened here): the credit, written below the picture, before the screen reaches
    // the top row again; then modern's line once more.
    for (const shown of [1, 0]) {
      await vice.write(L['title_page.row_left'], [1]);
      await vice.runTo(L['title_page.put_a']);
      const { LIN } = await vice.registers();
      assert.ok(LIN >= 251 || LIN < FIRST - 8, `the top row written on line ${LIN}, not on the screen`);
      await vice.runTo(L['title_page.got_keys']);
      const { LIN: done } = await vice.registers();
      assert.ok(done >= 251 || done < FIRST - 8, `and done by line ${done}`);
      assert.deepEqual(await title(vice), expected(1, shown), shown ? 'the credit' : "modern's line");
    }

    // Fire: the game, its riders modern's.
    await vice.joystick(JOY.FIRE);
    await vice.runTo(L.ready);
    await vice.joystick(0);
    assert.equal((await vice.read(RIDER_COL))[0], SCOOTER, "the riders' colour");
    assert.equal((await vice.read(L['people.rider_spd']))[0], SCOOT_SPEED, 'and speed');
    assert.deepEqual(await vice.read(L.RIDER_FRAMES, 5 * 64), scooters(), 'and frames');
  }, { machine: 'c128' }));

test('the texts in RAM bank 1: every message and every text of row 2 comes to the panel as it was written', () =>
  withProgram(file.prg, async (vice) => {
    await toTheGame(vice);
    await everyText(vice, L, { c128: true });
  }, { machine: 'c128' }));

// ---------- the two speeds ----------
// Sleazeburg128's two speeds (#207): 2 MHz in the border, for the main loop as well as the bottom interrupt, and
// 1 MHz while the video chip draws the city and the panel, from radio.top on line 40, before the city's first bad
// line can come, to the bottom interrupt on line 250. Driving, then standing among parked cars and people put one
// under another down the screen, more than the seven sprites, so that the multiplexer's interrupt comes after top.
test('Sleazeburg128 runs at 2 MHz in the border, the main loop too, and at 1 MHz from line 40 to the bottom interrupt', () =>
  withProgram(file.prg, async (vice) => {
    await toTheGame(vice);
    const w = new World({ wake: true });
    await pass(vice, L, w, 0, 'first');
    await intoTheCar(vice, w);
    const clock = async () => (await vice.read(VIC_CLOCK))[0] & 1, line = async () => (await vice.registers()).LIN;
    let muxes = 0, latest = 0;
    const frame = async (bits, what) => {
      await vice.joystick(bits);
      await vice.runTo(L['radio.top']);
      const top = await line();
      latest = Math.max(latest, top);
      assert.equal(await clock(), 1, `2 MHz to top, ${what}`);
      assert.ok(top >= TOP_LINE && top < BAD_LINE - 2, `top on line ${top}, before the city's first bad line can come, ${what}`);
      await vice.runTo(L['radio.next_line'] + 4); // (past its last write: VIC_CLOCK, the next interrupt's vector and line)
      const next = (await vice.read(0xfffe, 2)).readUInt16LE(0);
      assert.ok(next === L['sprites.mux'] || next === L['frame.split'], `then the multiplexer's or the split's, ${what}`);
      assert.equal(await clock(), 0, `1 MHz from top, ${what}`);
      if (next === L['sprites.mux']) {
        await vice.runTo(L['sprites.mux']);
        assert.equal(await clock(), 0, `1 MHz at the multiplexer's interrupt, on line ${await line()}, ${what}`);
        muxes++;
      }
      for (const at of ['frame.split', 'frame.panel_irq', 'radio.bottom']) {
        await vice.runTo(L[at]);
        assert.equal(await clock(), 0, `1 MHz at ${at}, ${what}`);
      }
      await vice.runTo(L['frame.bottom']); // (2 MHz from the bottom interrupt's start, in the border)
      const bottom = await line();
      assert.ok(bottom >= 250 && bottom < 252, `the bottom interrupt on line ${bottom}, ${what}`);
      assert.equal(await clock(), 1, `2 MHz from the bottom interrupt's start, ${what}`);
      await vice.runTo(L['frame.shown']);
      const end = await line();
      assert.ok(end >= 250 || end < TOP_LINE, `the bottom interrupt ends in the border, on line ${end}, ${what}`);
      assert.equal(await clock(), 1, `and leaves the main loop 2 MHz, ${what}`);
    };
    for (let i = 1; i <= 150; i++) await frame(i < 60 ? JOY.UP : i < 100 ? JOY.UP | JOY.RIGHT : JOY.UP | JOY.LEFT, `driving, frame ${i}`);
    await putCar(vice, L, w, 296, 208);
    for (let i = 0; i < 9; i++) {
      const at = { x: i & 1 ? 360 : 230, y: 136 + 16 * i };
      if (i < 5) await putTrafficCar(vice, L, w, i, { ...at, dir: 0, cruise: 0, col: 3, wreck: 1 });
      else await putPerson(vice, L, w.people, i - 5, { ...at, way: 1, spd: 0, col: 4, wait: 255 });
    }
    for (let i = 1; i <= 50; i++) await frame(0, `among the crowd, frame ${i}`);
    assert.ok(muxes >= 40, `the multiplexer's interrupt after top in ${muxes} frames`);
    console.log(`top on line ${latest} at the latest; the multiplexer's interrupt after it in ${muxes} frames`);
  }, { machine: 'c128' }));
