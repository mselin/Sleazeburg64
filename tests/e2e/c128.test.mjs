// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of Sleazeburg128 (src/c128.asm, the game built with C128=1 behind it), in x128, VICE's
// Commodore 128 in C128 mode: the title picture pixel by pixel, the machine left in C128 mode, and fire starting
// the game in RAM bank 0 with the I/O area in. The rest of the game is the C64's, held to its models by the other
// tests; what differs is where things sit in memory (docs/NOTES.md, "Sleazeburg128").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOY, ROOT } from './vice.mjs';
import { assemble, readPanel, withProgram } from './game.mjs';
import { World, pass } from './play.mjs';
import { HEIGHT, PALETTE, WIDTH, bitmap, colours, credit, layout, readPng, text, writePng } from '../../tools/picture.mjs';
import { logo128 } from '../../tools/logo128.mjs';
import { pack } from '../../tools/pack.mjs';

// The picture as the build makes it (Makefile): 128 on the plaque, laid out for Sleazeburg128, made afresh here.
const picture = bitmap(credit(text(logo128(colours(readPng(readFileSync(join(ROOT, 'assets/title-sunset.png')))))),
  readFileSync(join(ROOT, 'music/sunset.txt'), 'utf8')));
writeFileSync(join(ROOT, 'build/title128.bin'), Buffer.from(pack(layout(picture.koala, true))));
const game = assemble('c128/game', { defs: { TITLE: 1, C128: 1 } });
const L = game.labels;
const file = assemble('c128/sleazeburg128', {
  source: 'src/c128.asm', include: ['build/e2e/c128'], defs: { GAME_FILE: '"game.prg"', GAME_LABELS: '"game.labels.txt"' },
});
const FIRST = 51, LEFT = 24; // the screen's first line and pixel (vice.mjs's display)
const MMU_CR = 0xff00, MMU_MCR = 0xd505;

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

test('the program file: a BASIC 7 line at $1c01, ending before the MMU at $ff00', () => {
  const at = file.bytes.readUInt16LE(0);
  assert.equal(at, 0x1c01, 'loads where BASIC 7 programs go');
  assert.ok(at + file.bytes.length - 2 <= MMU_CR, `ends at $${(at + file.bytes.length - 2).toString(16)}`);
  assert.equal(file.bytes[2 + 4], 0x9e, 'SYS');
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

test('Sleazeburg128 in C128 mode: the title picture, then fire starts the game in RAM bank 0 with I/O in', () =>
  withProgram(file.prg, async (vice) => {
    await vice.runTo(L['title_page.each_frame']);
    await frames(vice, 3 * 312);
    assert.deepEqual(await wrong(vice), [], 'the picture');
    await screenshot(vice, 'screenshot-c128-title.png');
    await vice.joystick(JOY.FIRE);
    await vice.runTo(L.ready);
    // From here as the C64's: the program held to the models (play.mjs) frame by frame.
    const w = new World();
    await pass(vice, L, w, 0, 'first');
    assert.equal((await vice.read(MMU_CR))[0], 0x3e, 'RAM bank 0 everywhere, I/O at $d000');
    assert.equal((await vice.read(MMU_MCR))[0] & 0x40, 0, 'still in C128 mode');
    // The car radio's code in RAM bank 1 as the file has it (its variables and tunes change as it plays), and
    // bank 1's NMI, reset and IRQ vectors at its rti (src/bank1.asm).
    const F = file.labels, from = F.bank1_image - 0x1c01 + 2, code = F['tunes.flags'] - F.BANK1_AT;
    assert.equal(F.BANK1_AT, L['radio.bridge'] + 3, "the bridge's other half");
    const got = await vice.read(F.BANK1_AT, code, 'ram01'), want = Buffer.from(file.bytes.subarray(from, from + code));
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
    const rti = Buffer.alloc(6);
    for (let i = 0; i < 6; i += 2) rti.writeUInt16LE(F['tunes.nothing'], i);
    assert.deepEqual(await vice.read(0xfffa, 6, 'ram01'), rti, "bank 1's vectors");
    assert.equal((await vice.read(F['tunes.nothing'], 1, 'ram01'))[0], 0x40, 'an rti');
    assert.equal((await readPanel(vice))[0], '$000000 HEAT ***** HP????? CAR???   FIST', 'the game, running');
    for (let i = 1; i <= 100; i++) await pass(vice, L, w, i < 60 ? JOY.UP : JOY.UP | JOY.RIGHT, `driving, frame ${i}`);
    assert.ok(Math.abs(w.car.vx) + Math.abs(w.car.vy) > 0, 'the car moved');
    await screenshot(vice, 'screenshot-c128.png');
  }, { machine: 'c128' }));
