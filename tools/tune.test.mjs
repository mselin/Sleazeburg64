// SPDX-License-Identifier: GPL-2.0-or-later
// Tests of tools/tune.mjs: notes and their frequencies, reading tune files and what is wrong with them, the
// player's bytes, and its model's timing (hard restart, gate, waves, pulse sweep), worked out by hand here.
// The 6502 player is held to the model in tests/e2e/player.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAL_CLOCK, Player, REST, TABLE, TOP_NOTE, compile, emit, frequency, noteName, noteNumber, parseTune } from './tune.mjs';

const head = 'title T\nauthor A\nreleased 2026 B\n';
const tune = (body) => compile(parseTune(head + body));
const quiet = 'pattern r\n  . . . .\n';

test('notes: c-4 is 48 and a-4 57, names both ways, and nothing above a#7', () => {
  assert.equal(noteNumber('c-4'), 48);
  assert.equal(noteNumber('a-4'), 57);
  assert.equal(noteNumber('C#0'), 1);
  for (let n = 0; n <= TOP_NOTE; n++) assert.equal(noteNumber(noteName(n)), n);
  assert.equal(noteName(TOP_NOTE), 'a#7');
  assert.throws(() => noteNumber('b-7'), /higher than the player can play/);
  for (const bad of ['h-4', 'c-8', 'c4', 'e#4']) assert.throws(() => noteNumber(bad), /is not a note/);
});

test('every note\'s frequency is within 0.4 % of its pitch (a-4 440 Hz, PAL), and fits the SID\'s sixteen bits', () => {
  assert.ok(Math.max(...TABLE) < 0x10000);
  for (let n = 0; n <= TOP_NOTE; n++) {
    const hz = (frequency(n) * PAL_CLOCK) / 2 ** 24, want = 440 * 2 ** ((n - 57) / 12);
    assert.ok(Math.abs(hz / want - 1) < 0.004, `${noteName(n)}: ${hz.toFixed(2)} Hz, not ${want.toFixed(2)}`);
  }
  assert.equal(frequency(57), 7492); // (the octave's table halved, the low bits dropped: the usual PAL a-4 is 7493)
});

test('comments start a line or follow a space: c#4 is a note', () => {
  const p = parseTune(`${head}speed 3 # a comment\ninstrument sq\npattern p # and another\n  @sq c#4 d#4 # c-4\n` +
    'voice1 p\nvoice2 p\nvoice3 p\n');
  assert.equal(p.speed, 3);
  assert.deepEqual(p.patterns.get('p').steps, ['@sq', 'c#4', 'd#4']);
});

test('what is wrong with a tune file is said, with its line', () => {
  const good = 'speed 3\ninstrument sq\npattern p\n  @sq c-4 - d-4 .\n';
  const voices = 'voice1 p\nvoice2 p\nvoice3 p\n';
  assert.doesNotThrow(() => tune(good + voices));
  const wrong = [
    [`speed 3\ninstrument sq\n${voices}`, /no pattern p/],
    [good + 'voice1 p\nvoice2 p p\nvoice3 p\n', /voice2 plays 0 \+ 8 steps, voice1 0 \+ 4/],
    [good + 'voice1 p | p\nvoice2 p p\nvoice3 p p\n', /voice2 plays 0 \+ 8 steps, voice1 4 \+ 4/],
    [good + 'voice1 p+32\nvoice2 p\nvoice3 p\n', /voice1: transposed 32/],
    ['speed 3\ninstrument sq\npattern p\n  @sq c-0\nvoice1 p-1\nvoice2 p\nvoice3 p\n', /voice1: p-1 plays note -1, out of range/],
    [good + 'voice1 p\nvoice2 p\n', /nothing for voice3/],
    [good + voices + 'voice1 p\n', /line 11: a second voice1/],
    [good + 'voice2+ p\n' + voices, /line 8: voice2\+ before voice2/],
    ['speed 3\ninstrument sq\npattern p\n  c-4\n' + voices, /pattern p: a note before any @instrument/],
    ['speed 3\ninstrument sq\npattern p\n  @sq - c-4\n' + voices, /pattern p starts by holding a step/],
    ['speed 3\ninstrument sq\npattern p\n  @sq c-4 b-7\n' + voices, /line 7: b-7 is higher than the player can play/],
    ['speed 3\ninstrument sq wave=41:0 41:48\npattern p\n  @sq c-4 c-5\n' + voices, /voice1: p plays note 96, out of range/],
    ['speed 1\n' + good.slice(8) + voices, /line 4: speed must be 2 to 255, not 1/],
    ['speed 3\ninstrument sq wave=|\npattern p\n  @sq c-4\n' + voices, /line 5: instrument sq: its wave is empty/],
    ['speed 3\nfrobnicate\n', /line 5: "frobnicate"\?/],
  ];
  for (const [body, error] of wrong) assert.throws(() => tune(body), error, body);
  assert.throws(() => compile(parseTune('author A\nreleased 2026 B\nspeed 3\n' + good.slice(8) + voices)), /no title/);
});

test('the player\'s bytes: orders with transpositions and the loop, patterns, instruments and waves', () => {
  const c = tune('speed 4\nfilter cutoff=$123 res=5 voices=1,3 mode=bp\n' +
    'instrument sq ad=$12 sr=$34 pw=$567 sweep=-3 wave=41:0 21:12 | 11:=c-5 41:-12\ninstrument saw wave=21:0\n' +
    `pattern p\n  @sq c-4 - - d-4 @saw e-4 . . .\n${quiet}` +
    'voice1 p | p+2 p-1\nvoice2 r r | r r r r\nvoice3 p | p r r\n');
  assert.equal(c.speed, 4);
  assert.deepEqual(c.filter, [0x123 & 7, 0x123 >> 3, 0x55]);
  assert.equal(c.volume, 0x2f);
  assert.deepEqual(c.ostart, [0, 7, 16]);
  assert.deepEqual(c.orders, [
    0, 0xa2, 0, 0x9f, 0, 0xff, 1, // voice1: p (as it starts, untransposed), then from 1 p+2 and p-1 round again
    1, 1, 0xa0, 1, 1, 1, 1, 0xff, 9, // voice2: from 9 its transposition is said again, as it is reached from the end
    0, 0xa0, 0, 1, 1, 0xff, 17]);
  assert.deepEqual(c.patterns, [
    [0x82, 0xc0, 48, 0x80, 50, 0xc1, 52, 0x82, REST, 0xff],
    [0x83, REST, 0xff],
  ]);
  assert.deepEqual(c.insts, [
    { ad: 0x12, sr: 0x34, pwl: 0x67, pwh: 0x05, sweep: 0xfd, wave: 2 },
    { ad: 0, sr: 0xf0, pwl: 0x00, pwh: 0x08, sweep: 0, wave: 7 },
  ]);
  assert.deepEqual(c.wctrl, [0, 0xff, 0x41, 0x21, 0x11, 0x41, 0xff, 0x21, 0xff]);
  assert.deepEqual(c.wnote, [0x80, 0, 0, 12, 0x80 | 60, 0x74, 4, 0, 7]);
  assert.deepEqual(c.steps, { before: 8, after: 16 });
  assert.match(emit(c, 'x.txt'), /^; T, by A\. Copyright \(C\) 2026 B\.\n; Made by tools\/tune\.mjs from x\.txt/);
  assert.throws(() => tune(`speed 3\ninstrument sq\npattern p\n  @sq c-4${' -'.repeat(64)}\nvoice1 p\nvoice2 p\nvoice3 p\n`),
    /a note longer than 64 steps/);
  const long = tune(`speed 3\ninstrument sq\npattern p\n  @sq c-4${' .'.repeat(65)}\nvoice1 p\nvoice2 p\nvoice3 p\n`);
  assert.deepEqual(long.patterns[0], [0x80, 0xc0, 48, 0xbf, REST, 0x80, REST, 0xff]); // a long rest in two
});

/** Frames 1 to n of a tune, by the model: each frame's SID registers. */
function play(c, n) {
  const p = new Player(c), out = [null];
  for (let f = 1; f <= n; f++) {
    p.play();
    out.push(p.sid.slice());
  }
  return out;
}

test('the model\'s timing: a note at the first frame of its step, a hard restart in the frame before, the gate off for a rest', () => {
  const c = tune('speed 3\ninstrument sq ad=$12 sr=$34 pw=$123 sweep=2\n' +
    `pattern p\n  @sq c-4 - d-4 .\n${quiet}voice1 p\nvoice2 r\nvoice3 r\n`);
  const sid = play(c, 13);
  const ctrl = sid.slice(1).map((r) => r[4]);
  //            1     2     3     4     5     6     7     8     9     10    11    12    13
  assert.deepEqual(ctrl, [0x41, 0x41, 0x41, 0x41, 0x41, 0x40, 0x41, 0x41, 0x41, 0x40, 0x40, 0x40, 0x41]);
  const freq = (r) => r[0] | (r[1] << 8), env = (r) => [r[5], r[6]];
  for (const f of [1, 5, 6, 13]) assert.equal(freq(sid[f]), frequency(48), `c-4 at frame ${f}`);
  for (const f of [7, 12]) assert.equal(freq(sid[f]), frequency(50), `d-4 at frame ${f}`);
  for (const f of [1, 5, 7, 11]) assert.deepEqual(env(sid[f]), [0x12, 0x34], `the envelope at frame ${f}`);
  for (const f of [6, 12]) assert.deepEqual(env(sid[f]), [0, 0], `the hard restart at frame ${f}`);
  const pw = (r) => r[2] | (r[3] << 8);
  assert.deepEqual([1, 2, 6, 7, 8].map((f) => pw(sid[f])), [0x123, 0x125, 0x12d, 0x123, 0x125]);
  for (let f = 1; f <= 13; f++) assert.deepEqual([sid[f][11], sid[f][18]], [0, 0], 'voices 2 and 3 quiet');
});

test('the model\'s waves: an entry a frame, notes relative or absolute, round again from the |; pulse sweeping down', () => {
  const c = tune('speed 20\ninstrument w pw=$100 sweep=-3 wave=41:0 21:12 | 11:=c-5 41:-12\n' +
    `pattern p\n  @w e-3 - - -\n${quiet}voice1 p\nvoice2 r\nvoice3 r\n`);
  const sid = play(c, 8), e3 = noteNumber('e-3');
  const want = [[0x41, e3], [0x21, e3 + 12], [0x11, 60], [0x41, e3 - 12], [0x11, 60], [0x41, e3 - 12], [0x11, 60]];
  assert.deepEqual(sid.slice(1, 8).map((r) => [r[4], r[0] | (r[1] << 8)]), want.map(([ctrl, n]) => [ctrl, frequency(n)]));
  assert.deepEqual([1, 2, 3].map((f) => sid[f][2] | (sid[f][3] << 8)), [0x100, 0xfd, 0xfa]);
});

test('the title page tune: four bars before it goes round, sixteen round, and every frame the model plays in range', () => {
  const c = compile(parseTune(readFileSync(new URL('../music/sunset.txt', import.meta.url), 'utf8')));
  assert.equal(c.speed, 7);
  assert.deepEqual(c.steps, { before: 64, after: 256 });
  assert.deepEqual(c.credit, { title: 'SUNSET DRIVE', author: 'mselin, written with Claude Code', released: '2026 mselin' });
  const p = new Player(c);
  for (let f = 0; f < (64 + 256) * 7; f++) {
    p.play();
    assert.ok(p.note.every((n) => n <= TOP_NOTE) && p.sid.every((b) => b >= 0 && b < 256), `frame ${f + 1}`);
  }
});
