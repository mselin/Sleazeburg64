// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the music builds (`make music`), in VICE, with made-up tunes in place of the real ones (see
// test-tunes.mjs).
//
// They cover the code this project wrote around a tune: putting it where it plays from, calling it, crediting it on
// screen, and handing over from the title screen to the game. Whether a real tune sounds right is not something a
// test can tell.
//
// The game with a tune comes first, by itself, and then the title screen that starts it. (The game itself has no
// room for a tune: one test starts that from the title screen too.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { JOY, ROOT } from './vice.mjs';
import { INGAME, TITLE, writeTestTunes } from './test-tunes.mjs';
import {
  OUT, assemble, assets, camera, expectedReadout, pictureMismatches, readPanel, screenMismatches, screenText, withProgram,
} from './game.mjs';

// ---------- the builds, with made-up tunes ----------

const TUNES = `${OUT}/tunes`;
const manifest = writeTestTunes(join(ROOT, TUNES));
for (const role of ['title', 'ingame'])
  execFileSync(process.execPath, ['tools/sid.mjs', role, TUNES, manifest], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });

// The game with a tune. Its labels and program go where the title screen's source looks for them.
const GAME_DIR = `${OUT}/music`;
// VIEWER: the stick moves the window itself, so these tests can scroll exactly as they need.
const game = assemble('music/sleazeburg64-ingame', { defs: { MUSIC: 1, VIEWER: 1 }, include: [TUNES] });
execFileSync('cp', [game.labelFile, `${GAME_DIR}/labels-ingame.txt`], { cwd: ROOT });
const title = assemble('music/title', { source: 'src/title.asm', include: [GAME_DIR, TUNES] });
const G = game.labels;
const T = title.labels;

const CREDIT_FRAMES = 200;
const TITLE_SCREEN = 0x0400;
const HINT = 'JOYSTICK IN PORT 2. FIRE GOES FASTER';
const counter = async (vice) => (await vice.read(INGAME.counter, 2)).readUInt16LE(0);

// ---------- a tune in the game ----------

test('the tune is copied to its own address and started with the subtune the manifest names', () =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(G.ready);
    const code = Buffer.from(INGAME.code);
    const fixed = INGAME.song - INGAME.load; // the bytes before the ones init and play change
    assert.ok((await vice.read(INGAME.load, fixed)).equals(code.subarray(0, fixed)), 'the tune is at $e000');
    assert.equal((await vice.read(INGAME.song, 1))[0], INGAME.subtune - 1, 'init was given the subtune, counted from 0');
    assert.equal(await counter(vice), 0, 'play has not been called yet');
    const after = await vice.read(INGAME.load + code.length, 256);
    assert.ok(after.every((b) => b === 0), 'the page after the tune is cleared, for tunes that read past their end');
  }));

test('the tune is played exactly once a frame, by the interrupt, moving or not', () =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(G.ready);
    const start = await counter(vice);
    await vice.frames(G['frame.shown'], 100);
    assert.equal(await counter(vice) - start, 100);
    await vice.joystick(JOY.RIGHT | JOY.DOWN | JOY.FIRE); // moving the screens must not cost the tune a call
    await vice.frames(G['frame.shown'], 200);
    assert.equal(await counter(vice) - start, 300);
    await vice.joystick(0);
    await vice.frames(G['frame.shown'], 100);
    assert.equal(await counter(vice) - start, 400);
  }));

test('with the tune\'s load the game still makes every frame in time, and every frame is right', () =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(G.ready);
    const missed = async () => (await vice.read(G['frame.missed'], 2)).readUInt16LE(0);
    const before = await missed();
    await vice.joystick(JOY.RIGHT | JOY.DOWN | JOY.FIRE); // the most work there is: a new screen every other frame
    for (let pass = 1; pass <= 40; pass++) {
      await vice.runTo(G.ready);
      const [x, y] = await camera(vice, G);
      assert.deepEqual([x, y], [144 + 4 * pass, 128 + 4 * pass]);
      assert.deepEqual(await screenMismatches(vice, x, y, G), [], `screen and colours after ${pass} frames`);
      await vice.runTo(G['frame.bottom']);
      assert.deepEqual(await pictureMismatches(vice, x, y), [], `the picture after ${pass} frames`);
    }
    assert.equal(await missed() - before, 0, 'no frame was late');
  }));

test('the panel credits the tune: title, then author and copyright, then the hint, and round again', () =>
  withProgram(game.prg, async (vice) => {
    await vice.runTo(G.ready);
    const bottomRow = async () => (await readPanel(vice))[2];
    const lines = ['MUSIC: TEST TUNE', 'NOBODY (C) 2026 THE TESTS', HINT];
    assert.equal(await bottomRow(), lines[0], 'the title is up from the start');
    // Find the frame where it first changes, then each line must stay exactly its time.
    let waited = 0;
    while ((await bottomRow()) === lines[0]) {
      await vice.frames(G['frame.shown'], 1);
      assert.ok(++waited <= CREDIT_FRAMES, 'the title changes within its time');
    }
    for (let turn = 1; turn <= 4; turn++) {
      assert.equal(await bottomRow(), lines[turn % 3]);
      await vice.frames(G['frame.shown'], CREDIT_FRAMES - 1);
      assert.equal(await bottomRow(), lines[turn % 3], 'each line stays its full time');
      await vice.frames(G['frame.shown'], 1);
    }
    assert.deepEqual((await readPanel(vice)).slice(0, 2), ['SLEAZEBURG 64 - THE CITY VIEWER', expectedReadout(144, 128)], 'the other rows are left alone');
  }));

// ---------- the title screen, and the game it starts ----------

test('the title screen credits both tunes, says the build is not for distribution, and starts its tune', () =>
  withProgram(title.prg, async (vice) => {
    await vice.runTo(T.wait_fire);
    const rows = screenText(await vice.read(TITLE_SCREEN, 1000)).match(/.{40}/g).map((row) => row.trim());
    const shown = rows.filter((row) => row !== '');
    assert.deepEqual(shown, [
      'SLEAZEBURG 64',
      'MUSIC TEST BUILD - NOT FOR DISTRIBUTION',
      'MUSIC: TEST FANFARE',
      'NOBODY (C) 2026 THE TESTS',
      'THEN, IN THE GAME',
      'MUSIC: TEST TUNE',
      'NOBODY (C) 2026 THE TESTS',
      'PRESS FIRE - JOYSTICK IN PORT 2',
    ]);
    assert.equal((await vice.read(TITLE.mark, 1))[0], 42, 'the title tune was started');
    assert.equal((await vice.read(0xdc02, 1))[0], 0, 'the joystick lines are inputs');
    // The file goes past the end of BASIC's memory, and BASIC still ran it: its end-of-program pointer, set
    // as LOAD sets it, is where the file ends.
    const end = (await vice.read(0x2d, 2)).readUInt16LE(0);
    assert.equal(end, 0x0801 + title.bytes.length - 2, 'BASIC knows where the program ends');
    assert.ok(end > 0xa000 && end <= 0xd000, `the program ends at ${end.toString(16)}, past a000 and before d000`);
  }));

/** The game built with `defs`, and the title screen with it, in a directory of their own. */
function withTheGame(name, defs) {
  const dir = `${OUT}/${name}`;
  const plain = assemble(`${name}/sleazeburg64-ingame`, { defs });
  execFileSync('cp', [plain.labelFile, `${dir}/labels-ingame.txt`], { cwd: ROOT });
  return { plain, wrapped: assemble(`${name}/title`, { source: 'src/title.asm', include: [dir, TUNES] }) };
}

test('the whole game, traffic and all, fits behind the title screen, as `make music` builds it', () => {
  const { wrapped } = withTheGame('music-whole', {}); // (src/title.asm checks its own length)
  assert.ok(wrapped.bytes.length + 0x0801 - 2 <= 0xd000);
});

test('with the game itself, which has no tune: the title says so, and fire starts the game, moved into place whole', () => {
  // The game as `make music` carries it: with its code at $e000, where a tune would play from.
  const { plain, wrapped } = withTheGame('music-plain', { SPAWN: 0 });
  const P = plain.labels, W = wrapped.labels;
  return withProgram(wrapped.prg, async (vice) => {
    await vice.runTo(W.wait_fire);
    const rows = screenText(await vice.read(TITLE_SCREEN, 1000)).match(/.{40}/g).map((row) => row.trim());
    assert.deepEqual(rows.filter((row) => row !== '').slice(4, 6), ['THEN THE GAME, WHICH HAS NO ROOM', 'FOR A TUNE OF ITS OWN']);
    await vice.joystick(JOY.FIRE);
    await vice.runTo(P.start);
    await vice.joystick(0);
    const codeSize = P.code_end - 0x080d;
    assert.ok((await vice.read(0x080d, codeSize)).equals(plain.bytes.subarray(2 + 12, 2 + 12 + codeSize)), 'code');
    const lowAt = 2 + P.PLAYER_FRAMES - 0x0801, lowSize = P.boot_end - P.PLAYER_FRAMES;
    assert.ok((await vice.read(P.PLAYER_FRAMES, lowSize)).equals(plain.bytes.subarray(lowAt, lowAt + lowSize)), 'the player\'s frames and the code after them');
    const dataAt = 2 + P.charset - 0x0801;
    assert.ok((await vice.read(P.charset, P.file_end - P.charset)).equals(plain.bytes.subarray(dataAt)), 'data, the waiting part packed');
    await vice.runTo(P.ready);
    // (Not the whole of it: the panel's values live there too.) A routine of it, byte for byte.
    const at = (label) => 2 + P.extra_image - 0x0801 + (P[label] - P.EXTRA_CODE);
    assert.ok(P['status.said'] >= 0xe000 && P['status.update'] > P['status.said'], 'the panel runs from $e000 (say is said)');
    const say = Buffer.from(plain.unpacked.subarray(at('status.said'), at('status.update'))); // (packed in the file itself)
    const got = await vice.read(P['status.said'], say.length);
    // (What said writes in itself: the addresses it unpacks from, where the text ends, and its working.)
    const written = ['status.get0', 'status.get1', 'status.get2'].flatMap((l) => [P[l] + 1, P[l] + 2])
      .concat([P['status.up_to'], P['status.first'], P['status.second']]);
    for (const a of written) got[a - P['status.said']] = say[a - P['status.said']];
    assert.ok(got.equals(say), 'its code at $e000, copied up');
    assert.equal((await readPanel(vice))[0], '$000000 HEAT ***** HP????? CAR???   FIST', 'and the game runs it');
  });
});

test('the title screen waits for fire while its tune runs from interrupts: directions do not start the game', () =>
  withProgram(title.prg, async (vice) => {
    await vice.runTo(T.wait_fire);
    await vice.joystick(JOY.UP | JOY.DOWN | JOY.LEFT | JOY.RIGHT);
    await vice.frames(T.wait_fire, 4000); // would time out if the program had left the title screen
    assert.equal((await vice.registers()).PC, T.wait_fire);
    const [irqs, nmis] = await vice.read(TITLE.irqCount, 2);
    assert.ok(irqs > 0 && nmis > 0, `the tune's interrupts are running (${irqs} raster, ${nmis} timer)`);
  }));

test('fire on the title screen starts the game, moved into place whole and playing its tune', () =>
  withProgram(title.prg, async (vice) => {
    await vice.runTo(T.wait_fire);
    await vice.frames(T.wait_fire, 4000); // long enough for the title tune's interrupts to be going
    assert.ok((await vice.read(TITLE.irqCount, 2)).every((count) => count > 0));
    await vice.joystick(JOY.FIRE);
    // Before the game is moved the title tune must be stopped for good: its code is about to be overwritten.
    // The counters sit in the gap the move leaves alone, so they can be read again afterwards.
    assert.ok(TITLE.irqCount >= G.code_end && TITLE.irqCount < 0x3000, 'the counters are out of the way of the move');
    await vice.runTo(T.move_game);
    const stoppedAt = await vice.read(TITLE.irqCount, 2);
    await vice.runTo(G.start);
    await vice.joystick(0);
    assert.deepEqual(await vice.read(TITLE.irqCount, 2), stoppedAt, 'no interrupt of the title tune ran during the move');

    // Every byte of the game is where the game built on its own has it: code after its BASIC line, then the
    // data from the character set to the end. (The gap between them, the screens, holds nothing and is not
    // carried.) This is checked as the game starts, before it changes any of its own code.
    const codeSize = G.code_end - 0x080d;
    assert.ok((await vice.read(0x080d, codeSize)).equals(game.bytes.subarray(2 + 12, 2 + 12 + codeSize)), 'code');
    const dataAt = 2 + G.charset - 0x0801;
    // The tune's waiting copy is part of the data and nothing writes to it, so it compares too.
    assert.ok((await vice.read(G.charset, G.file_end - G.charset)).equals(game.bytes.subarray(dataAt)), 'data');
    assert.ok((await vice.read(G.charset, 2048)).equals(assets.chars));
    assert.equal((await vice.read(0xd01a, 1))[0] & 15, 0, 'the title tune\'s raster interrupt is off');
    assert.equal((await vice.read(0xdd0e, 1))[0] & 1, 1, 'the title tune did have its timer going');

    // The machine is the game's: it draws, keeps its frames, and plays its own tune.
    await vice.runTo(G.ready);
    assert.equal((await vice.read(0x01, 1))[0] & 7, 5);
    assert.deepEqual(await screenMismatches(vice, 144, 128, G), [], 'the city is drawn');
    assert.equal((await readPanel(vice))[2], 'MUSIC: TEST TUNE');
    const start = await counter(vice);
    await vice.frames(G['frame.shown'], 50);
    assert.equal(await counter(vice) - start, 50, 'the game tune is playing');
    await vice.runTo(G.ready);
    await vice.runTo(G['frame.bottom']);
    assert.deepEqual(await pictureMismatches(vice, 144, 128), [], 'the picture, split and panel included');
  }));
