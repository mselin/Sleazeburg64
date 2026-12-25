// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the screen: the copy made ahead (video.ahead in src/video.asm), and the interrupts in the middle
// of a sum in decimal (src/irq.asm, src/sprites.asm).
//
// When the window is about to cross into the next character, the frame before copies what it has time for onto the
// screen not shown, and the pass that crosses does only the rest. The picture must be just as it would be with the
// whole copy: when the copy was made ahead (the first test), and when what is there must not be used (the second).
//
// The interrupts come at any time, so also while the main loop counts money or time in decimal, and the 6510 leaves
// that on for them. The last test has every interrupt of a frame come so.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOY } from './vice.mjs';
import { assemble, withProgram } from './game.mjs';
import { World, assertPicture, missed, pass, putCar, putOnFoot, putTrafficCar } from './play.mjs';
import { putPerson } from './people-model.mjs';

// No traffic and no Big Honk: nothing but the car and the window.
const game = assemble('screen', { defs: { SPAWN: 0, HONK: 0 } });
const L = game.labels;
const EAST = 5; // the copy for the window moving one character right: (0 + 1) * 3 + 1 + 1

test('driving slowly east, the copy for each crossing is made ahead, and the picture is right after it', () =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(L.ready);
    const w = new World({ honk: false, traffic: { spawn: false } });
    await pass(vice, L, w, 0, 'first');
    // The long street at the top of the city, facing east.
    await putCar(vice, L, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `put there, ${i} frames`);
    const before = await missed(vice, L);
    let crossings = 0, ready = 0, crossed = false;
    for (let i = 1; i <= 240; i++) {
      // About a pixel a frame: the window crosses a character every eight or so.
      const bits = w.car.vx < 240 ? JOY.UP : 0;
      if (crossed) await assertPicture(vice, L, w, `after a crossing, ${i - 1} frames`, bits);
      const [way] = await vice.read(L['video.pre_way'], 1), [front] = await vice.read(L['video.front'], 1);
      const cell = w.cam.x >> 3;
      await pass(vice, L, w, bits, `driving east, ${i} frames`);
      crossed = (w.cam.x >> 3) !== cell;
      if (crossed) {
        crossings++;
        if (way === EAST + 9 * front) ready++;
        assert.equal((await vice.read(L['video.pre_way'], 1))[0], 0xff, 'and what was made ahead is used up');
      }
    }
    assert.ok(crossings >= 15, `the window crossed into the next character (${crossings} times)`);
    assert.ok(ready >= crossings - 1, `the copy was begun ahead for all but the first of them (${ready})`);
    assert.equal(await missed(vice, L) - before, 0, 'no frame was late');
  }));

test('whatever is on the screen not shown, and whatever copy is said to be begun, a crossing leaves the picture right', () =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(L.ready);
    const w = new World({ honk: false, traffic: { spawn: false } });
    await pass(vice, L, w, 0, 'first');
    await putCar(vice, L, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `put there, ${i} frames`);
    // Rubbish on the screen not shown, and a copy for the window moving down said to be begun on it, most of
    // its columns done: the window moves east, so none of that may be used.
    const [front] = await vice.read(L['video.front'], 1);
    await vice.write(front ? L.SCREEN_A : L.SCREEN_B, Array(21 * 40).fill(1));
    await vice.write(L['video.pre_way'], [7 + 9 * front]);
    await vice.write(L['video.pre_next'], [10]);
    let crossings = 0;
    for (let i = 1; i <= 60 && crossings < 3; i++) {
      const cell = w.cam.x >> 3;
      await pass(vice, L, w, JOY.UP, `driving east, ${i} frames`);
      if ((w.cam.x >> 3) !== cell) {
        crossings++;
        await assertPicture(vice, L, w, `after crossing ${crossings}`, JOY.UP);
      }
    }
    assert.equal(crossings, 3);
  }));

test('an interrupt in the middle of a sum in decimal still counts in binary: every sprite is shown, in the same frame', () =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(L.ready);
    const w = new World({ honk: false, traffic: { spawn: false } });
    await pass(vice, L, w, 0, 'first');
    await putOnFoot(vice, L, w, 200, 24, 0);
    for (let i = 1; i <= 3; i++) await pass(vice, L, w, 0, `put there, ${i} frames`);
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
