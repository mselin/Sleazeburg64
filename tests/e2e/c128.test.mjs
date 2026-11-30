// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of Sleazeburg128 (src/c128.asm, the game built with C128=1 behind it), in x128, VICE's
// Commodore 128 in C128 mode: the title picture pixel by pixel, the machine left in C128 mode, and fire starting
// the game in RAM bank 0 with the I/O area in. The rest of the game is the C64's, held to its models by the other
// tests; what differs is where things sit in memory (docs/NOTES.md, "Sleazeburg128").
import { test } from 'node:test';
import assert from 'node:assert/strict';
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
    assert.equal((await readPanel(vice))[0], '$000000 HEAT ***** HP????? CAR???   FIST', 'the game, running');
    for (let i = 1; i <= 100; i++) await pass(vice, L, w, i < 60 ? JOY.UP : JOY.UP | JOY.RIGHT, `driving, frame ${i}`);
    assert.ok(Math.abs(w.car.vx) + Math.abs(w.car.vy) > 0, 'the car moved');
    await screenshot(vice, 'screenshot-c128.png');
  }, { machine: 'c128' }));
