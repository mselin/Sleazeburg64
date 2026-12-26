// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of modern's riders in Sleazeburg128 (src/people.asm, src/title-page.asm).
//
// Set to modern on the title page, as a player sets it, the riders are scooter riders in light green at the
// scooter's speed, on the deck the way they go, lying beside it when knocked down and dropping nothing, and someone
// in the skaters' colour is a passer-by. The real program runs in x128, the models held to it frame by frame
// (people-model.mjs, setRiders).
//
// Classic's skaters are riders.test.mjs's, in the C64 build; c128.test.mjs drives on classic.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOY, ROOT } from './vice.mjs';
import { RIDER_SPRITE, assemble, assets, readPanel, screenText, withProgram } from './game.mjs';
import { World, assertPicture, missed, pass, putCar, putOnFoot } from './play.mjs';
import { P, putPerson, setRiders } from './people-model.mjs';
import { K } from './pickups-model.mjs';
import { readPng, title128 } from '../../tools/picture.mjs';

// The title picture as the build makes it (Makefile), for the title page the game starts with.
writeFileSync(join(ROOT, 'build/title128.bin'),
  title128(readPng(readFileSync(join(ROOT, 'assets/title-sunset.png'))), readFileSync(join(ROOT, 'music/sunset.txt'), 'utf8')).bin);
const game = assemble('riders128/game', { defs: { TITLE: 1, C128: 1, SPAWN: 0, HONK: 0 } });
const L = game.labels;
const file = assemble('riders128/sleazeburg128', {
  source: 'src/c128.asm', include: ['build/e2e/riders128'], defs: { GAME_FILE: '"game.prg"', GAME_LABELS: '"game.labels.txt"' },
});

const CIA1_PORT_B = 0xdc01, CIA1_DDR_B = 0xdc03, D_ROW = 0x04; // D: the keyboard's column 2 (port A), row 2 (port B)
const RIDER_COL = 0xff; // people.RIDER_COL: the riders' colour, zero page (a constant: not in the labels)

// The game on modern: D pressed on the title page for one of its reads (held as c128.test.mjs holds it), then fire.
const run = (body) =>
  withProgram(file.prg, async (vice) => {
    await vice.runTo(L['title_page.got_keys']);
    await vice.write(CIA1_PORT_B, [~D_ROW & 0xff]);
    await vice.write(CIA1_DDR_B, [D_ROW]);
    await vice.runTo(L['title_page.got_keys']);
    await vice.write(CIA1_DDR_B, [0]);
    await vice.write(CIA1_PORT_B, [0xff]);
    await vice.joystick(JOY.FIRE);
    await vice.runTo(L.ready);
    await vice.joystick(0);
    // (The title page's own byte is gone, under what was unpacked: in play the setting is the riders' colour.)
    assert.equal((await vice.read(RIDER_COL))[0], P.SCOOTER, 'modern');
    assert.equal((await vice.read(L['people.rider_spd']))[0], P.SCOOT_SPEED, "the scooter riders' speed");
    setRiders(true);
    const w = new World({ honk: false, traffic: { spawn: false }, cams: { F: file.labels, modern: true } });
    await pass(vice, L, w, 0, 'first');
    await body(vice, w);
  }, { machine: 'c128' });

async function hold(vice, w, bits, frames, what) {
  for (let i = 1; i <= frames; i++) await pass(vice, L, w, bits, `${what}, frame ${i}`);
}

/** A scooter rider at their speed in place `i`, or as `fields` say. */
const rider = (vice, w, i, fields) => putPerson(vice, L, w.people, i, { col: P.SCOOTER, spd: P.SCOOT_SPEED, ...fields });

test('modern: a scooter rider goes at their speed, on the deck the way they go, and the picture is right', () =>
  run(async (vice, w) => {
    assert.ok((await vice.read(L.RIDER_FRAMES, 5 * 64)).equals(assets.scooters), "the scooter riders' frames");
    assert.ok(!assets.scooters.equals(assets.skaters), 'not the skaters');
    assert.ok(!P.SHIRTS.includes(P.SCOOTER), `no passer-by wears colour ${P.SCOOTER}`);
    // On the pavement down the west side of the first block, going south, the player standing by.
    await putOnFoot(vice, L, w, 60, 100, 6);
    await hold(vice, w, 0, 3, 'put on foot');
    const p = await rider(vice, w, 3, { x: 40, y: 120, way: 1, wait: 255 });
    const late = await missed(vice, L), y0 = p.y, spd = P.SCOOT_SPEED;
    for (let i = 1; i <= 20; i++) {
      await pass(vice, L, w, 0, `riding, ${i} frames`);
      assert.equal(p.pointer, RIDER_SPRITE + 1, 'facing south');
    }
    assert.ok(p.y - y0 >= 18 * spd && p.y - y0 <= 21 * spd, `their speed (${(p.y - y0) / 256} pixels in 20 frames)`);
    assert.ok(w.list.some((s) => s.pointer === RIDER_SPRITE + 1 && s.colour === (p.col | 0x80)), 'listed, in their colour');
    await assertPicture(vice, L, w, 'a scooter rider');
    assert.equal(await missed(vice, L) - late, 0, 'no frame was late');
  }));

test('modern: run over, a scooter rider lies beside the scooter, and drops nothing, even on a roll for cash', () =>
  run(async (vice, w) => {
    // The street at the top of the city, facing east, a rider in the road ahead, standing still.
    await putCar(vice, L, w, 200, 24, 0);
    await hold(vice, w, 0, 3, 'put there');
    w.pickups.seed = 1; // (its first byte, 2, is a roll for cash)
    await vice.write(L['pickups.seed'], [1, 0]);
    const p = await rider(vice, w, 2, { x: 290, y: 24, way: 1, spd: 0, wait: 255 });
    for (let i = 1; i <= 120 && !p.down; i++) await pass(vice, L, w, JOY.UP, `driving at them, ${i} frames`);
    assert.equal(p.down, P.DOWN_TIME, 'run over');
    assert.equal(p.pointer, RIDER_SPRITE + 4, 'lying beside it');
    assert.ok(w.pickups.drops.every((d) => d.kind === K.AWAY), 'nothing dropped');
    assert.equal(w.pickups.seed, 1, 'and no roll for it');
    await pass(vice, L, w, JOY.DOWN, 'braking');
    await assertPicture(vice, L, w, 'a scooter rider lying', JOY.DOWN);
  }));

test("modern: someone in the skaters' colour is no rider, and drops what a passer-by drops", () =>
  run(async (vice, w) => {
    await putCar(vice, L, w, 200, 24, 0);
    await hold(vice, w, 0, 3, 'put there');
    w.pickups.seed = 1;
    await vice.write(L['pickups.seed'], [1, 0]);
    const p = await putPerson(vice, L, w.people, 2, { col: P.SKATER, spd: 0, x: 290, y: 24, way: 1, wait: 255 });
    assert.ok(!p.rider);
    for (let i = 1; i <= 120 && !p.down; i++) await pass(vice, L, w, JOY.UP, `driving at them, ${i} frames`);
    assert.equal(p.pointer, P.SPRITE + P.DOWN_FRAME, 'lying as a passer-by does');
    assert.notEqual(w.pickups.seed, 1, 'a roll for a drop');
  }));

/** Job n, one of the two rider jobs, started at the first J, and a frame or two for the panel. */
async function startRiderJob(vice, w, n) {
  await vice.write(K.JOB_VARS + 64, [n]); // (the next job, in the program and the model)
  w.pickups.job.next = n;
  const j = w.pickups.items[K.J_FIRST];
  await putOnFoot(vice, L, w, j.col * 16 + 8, j.row * 16 + 8, 6);
  for (let i = 1; i <= 6 && !w.pickups.job.on; i++) await pass(vice, L, w, 0, `at a J, ${i} frames`);
  assert.equal(w.pickups.job.on, 1, 'started');
  await hold(vice, w, 0, 2, 'started');
}

test('modern: the rider job is SCOOTER SEASON, its words the scooter riders\', and a scooter rider the player kills counts', () =>
  run(async (vice, w) => {
    await startRiderJob(vice, w, 1);
    assert.match(screenText(await vice.read(L.msg_buf, 64)), /^FLATTEN 3 E-SCOOTER BROS\. THE PAVEMENT THANKS YOU\./);
    assert.equal((await readPanel(vice))[1], 'SCOOTER SEASON      0/3            1:50');
    await vice.write(L['status.knife'], [1]);
    w.pickups.knife = 1;
    await putOnFoot(vice, L, w, 40, 150, 6);
    await hold(vice, w, 0, P.STAB_WAIT, 'put on the pavement');
    const p = await rider(vice, w, 3, { x: 40, y: 150 - P.STAB_REACH, way: 1, spd: 0, wait: 255 });
    await pass(vice, L, w, JOY.FIRE, 'the stab');
    assert.equal(p.down, P.DOWN_TIME - 1, 'killed');
    await hold(vice, w, 0, 2, 'counted');
    assert.match((await readPanel(vice))[1], /^SCOOTER SEASON      1\/3 /);
  }));

test('modern: the second rider job is MICROMOBILITY AUDIT, five scooter riders', () =>
  run(async (vice, w) => {
    await startRiderJob(vice, w, 5);
    const said = screenText(await vice.read(L.msg_buf, 64)), [, row2] = await readPanel(vice);
    assert.ok(said.startsWith('5 MORE SCOOTER BROS. THEY RESPAWN FASTER THAN POTHOLES.'), said);
    assert.equal(row2, 'MICROMOBILITY AUDIT 0/5            2:20');
  }));
