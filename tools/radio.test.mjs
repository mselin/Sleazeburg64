// SPDX-License-Identifier: GPL-2.0-or-later
// Tests of tools/radio.mjs: what the car radio will not play, voices going round on their own, the bytes and
// variables it emits, and its model's timing (hard restart, waves, slide), its sharing of the SID with the
// game's sounds, on foot and near the bottom interrupt, worked out by hand here. The 6502 player is held to
// the model in tests/e2e/radio.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOTTOM, PW, RESTORE, Radio, SKIP, VARS, compileRadio, emitRadio } from './radio.mjs';
import { REST, TOP_NOTE, compile, frequency, noteNumber, parseTune } from './tune.mjs';

const head = 'title T\nauthor A\nreleased 2026 B\n';
const radio = (body) => compileRadio(parseTune(head + body));
const good = 'speed 3\ninstrument sq\npattern p\n  @sq c-4 - d-4 .\n';
const voices = 'voice1 p\nvoice2 p\nvoice3 p\n';
const quiet = 'pattern r\n  . . . .\n';

/** The model's SID after each of so many frames (sid[0] before the first), each frame with the inputs given. */
function play(c, frames, inputs = () => ({})) {
  const r = new Radio(c);
  const out = [r.sid.slice()];
  for (let f = 1; f <= frames; f++) {
    r.frame(inputs(f));
    out.push(r.sid.slice());
  }
  return out;
}
const freq = (r, v = 0) => r[7 * v] | (r[7 * v + 1] << 8);

test('what the car radio will not play is said', () => {
  assert.doesNotThrow(() => radio(good + voices));
  const wrong = [
    ['filter cutoff=$300 res=8 voices=2 mode=lp\n' + good + voices, /the car radio has no filter/],
    ['volume 12\n' + good + voices, /plays at the game's volume/],
    ['speed 2\n' + good.slice(8) + voices, /speed must be 3 or more/],
    [good.replace('sq', 'sq sweep=2') + voices, /instrument sq: the car radio has no sweep/],
    [good.replace('sq', 'sq pw=$400') + voices, /instrument sq: the car radio's pulse width is the siren's, \$800/],
    [good.replace('sq', 'sq wave=41:0 21:0 11:0') + voices, /instrument sq: the car radio's waves are one or two entries/],
    [good.replace('sq', 'sq wave=41:0 | 21:0') + voices, /instrument sq: the car radio's waves are one or two entries/],
    [good + 'voice1 p p p\nvoice2 p p\nvoice3 p\n', /voice2 plays 0 \+ 8 steps, voice1 0 \+ 12/],
  ];
  for (const [body, error] of wrong) assert.throws(() => radio(body), error, body);
  const long = Array.from({ length: 12 }, (_, i) => `pattern q${i}\n  @sq ${'c-4 d-4 '.repeat(8)}\n`).join('');
  assert.throws(() => radio(good + long + 'voice1 ' + Array.from({ length: 12 }, (_, i) => `q${i}`).join(' ') + '\nvoice2 q0\nvoice3 q0\n'),
    /the car radio's tune is \d+ bytes: with its player's 47 more than its page/);
  assert.throws(() => compile(parseTune(head + good.replace('sq', 'sq slide=-1') + voices)), /instrument sq: slide is for the car radio/);
});

test('each voice goes round on its own: the longest is the tune\'s round, the others go into it', () => {
  const c = radio(good + 'voice1 p\nvoice2 p p\nvoice3 p p p p\n');
  assert.deepEqual(c.steps, { before: 0, after: 16 });
  assert.throws(() => compile(parseTune(head + good + 'voice1 p\nvoice2 p p\nvoice3 p p p p\n')), /voice2 plays 0 \+ 8 steps, voice1 0 \+ 4/);
  // Voice 1 plays its four steps four times over voice 3's sixteen: the same in each.
  const sid = play(c, 16 * 3);
  for (let f = 1; f <= 12; f++) {
    for (const k of [1, 2, 3]) assert.deepEqual(sid[f + 12 * k].slice(0, 7), sid[f].slice(0, 7), `frame ${f}, round ${k + 1}`);
  }
});

test('the emitted tune: its tables, and the variables as the model starts them, all in one page', () => {
  const c = radio(good + voices);
  const inc = emitRadio(c, 'x.txt');
  assert.match(inc, /^; T, by A\. Copyright \(C\) 2026 B\.\n; Made by tools\/radio\.mjs from x\.txt/);
  assert.match(inc, /^SPEED +=  ?3$/m);
  assert.match(inc, /^INSTS +=  ?1$/m);
  assert.match(inc, /^tick +\.byte 0$/m);
  assert.match(inc, /^left +\.byte 1, 1, 1$/m); // (read ahead: each voice's first note starts in the first frame)
  assert.match(inc, /^gate +\.byte 254, 254, 254$/m);
  assert.match(inc, new RegExp(`^pnote +\\.byte ${[48, 48, 48].join(', ')}$`, 'm'));
  const vars = inc.slice(inc.indexOf('; The player')).match(/\.byte [^\n]*/g).map((l) => l.split(',').length);
  assert.equal(vars.reduce((a, b) => a + b), VARS);
  assert.equal(VARS, 47);
  assert.ok(c.size + VARS <= 256);
});

test('the model\'s timing: a note at the first frame of its step, a hard restart in the frame before, the gate off for a rest', () => {
  const c = radio(good.replace('sq', 'sq ad=$12 sr=$34') + `${quiet}voice1 p\nvoice2 r\nvoice3 r\n`);
  const sid = play(c, 13);
  //                                1     2     3     4     5     6     7     8     9     10    11    12    13
  assert.deepEqual(sid.slice(1).map((r) => r[4]), [0x41, 0x41, 0x41, 0x41, 0x41, 0x40, 0x41, 0x41, 0x41, 0x40, 0x40, 0x40, 0x41]);
  const env = (r) => [r[5], r[6]];
  for (const f of [1, 5, 6, 13]) assert.equal(freq(sid[f]), frequency(48), `c-4 at frame ${f}`);
  for (const f of [7, 12]) assert.equal(freq(sid[f]), frequency(50), `d-4 at frame ${f}`);
  for (const f of [1, 5, 7, 11]) assert.deepEqual(env(sid[f]), [0x12, 0x34], `the envelope at frame ${f}`);
  for (const f of [6, 12]) assert.deepEqual(env(sid[f]), [0, 0], `the hard restart at frame ${f}`);
  for (let f = 0; f <= 13; f++) {
    assert.deepEqual([sid[f][11], sid[f][18]], [0, 0], 'voices 2 and 3 quiet');
    for (let v = 0; v < 3; v++) assert.deepEqual([sid[f][7 * v + 2], sid[f][7 * v + 3]], [PW & 255, PW >> 8], 'the pulse width');
  }
});

test('the model\'s waves: the first entry for a note\'s first frame, the second after; the slide from its third', () => {
  const c = radio(`speed 20\ninstrument w wave=81:=c-6 11:-12 slide=-3\npattern p\n  @w e-3 - - -\n${quiet}voice1 p\nvoice2 r\nvoice3 r\n`);
  const sid = play(c, 6), e2 = noteNumber('e-2'), down = frequency(e2) >> 8;
  assert.deepEqual(sid.slice(1, 3).map((r) => [r[4], freq(r)]), [[0x81, frequency(noteNumber('c-6'))], [0x11, frequency(e2)]]);
  assert.deepEqual(sid.slice(3, 7).map((r) => [r[4], r[0], r[1]]),
    [3, 6, 9, 12].map((d) => [0x11, frequency(e2) & 255, (down - d) & 255]));
  const up = radio(`speed 9\ninstrument w wave=41:12 21:0\npattern p\n  @w a-3 b-3\n${quiet}voice1 p\nvoice2 r\nvoice3 r\n`);
  const s = play(up, 12), a = noteNumber('a-3'), b = noteNumber('b-3');
  assert.deepEqual([1, 2, 9, 10, 11].map((f) => [s[f][4], freq(s[f])]),
    [[0x41, frequency(a + 12)], [0x21, frequency(a)], [0x20, frequency(a)], [0x41, frequency(b + 12)], [0x21, frequency(b)]]);
});

test('the radio holds near the bottom interrupt, and on foot; a sound\'s voice is the sound\'s', () => {
  const c = radio(good.replace('sq', 'sq ad=$12 sr=$34') + voices);
  const r = new Radio(c);
  for (const raster of [BOTTOM - SKIP, BOTTOM - 1]) {
    assert.equal(r.frame({ raster }), false);
    assert.deepEqual(r.sid, new Radio(c).sid, `nothing at line ${raster}`);
  }
  for (const raster of [BOTTOM - SKIP - 1, BOTTOM, 311]) assert.equal(new Radio(c).frame({ raster }), true, `line ${raster}`);

  // On foot nothing goes on and every voice is let go; in a car again it goes on where it was.
  const walk = play(c, 11, (f) => ({ foot: f >= 2 && f <= 5 }));
  const ride = play(c, 7);
  for (const f of [2, 5]) assert.deepEqual([0, 1, 2].map((v) => walk[f][7 * v + 4]), [0x40, 0x40, 0x40], `on foot at frame ${f}`);
  for (let f = 6; f <= 11; f++) {
    assert.deepEqual(walk[f].filter((_, i) => i % 7 !== 4), ride[f - 4].filter((_, i) => i % 7 !== 4), `frame ${f}`);
    assert.equal(walk[f][4], f < 11 ? 0x40 : 0x41, `frame ${f}: quiet until its next note`);
  }

  // While the siren has voice 1 the radio writes only what the siren set up, and the voice's note is silent till
  // its next; the other voices play on.
  const siren = play(c, 7, (f) => ({ busy: [f >= 2 && f <= 3, false, false] }));
  const sid = siren[3];
  for (const [reg, value] of Object.entries(RESTORE[0])) assert.equal(sid[reg], value);
  assert.deepEqual([sid[0], sid[1], sid[4]], [siren[1][0], siren[1][1], siren[1][4]], 'the siren\'s own registers left alone');
  assert.equal(siren[4][4], 0x40, 'voice 1 silent once the siren stops');
  assert.equal(siren[4][11], 0x41, 'voice 2 plays on');
  assert.equal(siren[7][4], 0x41, 'voice 1\'s next note');
  for (let v = 1; v < 3; v++) {
    const busy = [0, 1, 2].map((x) => x === v);
    const s = play(c, 1, () => ({ busy }))[1];
    for (const [reg, value] of Object.entries(RESTORE[v])) assert.equal(s[reg], value, `voice ${v + 1}: register ${reg}`);
  }
  assert.deepEqual(RESTORE.map((r) => Object.keys(r).map(Number)), [[5, 6], [7, 8, 12], [14, 19, 20]]);
});

test('NEON MILE: 23 s round, again and again the same, and every frame the model plays in range', () => {
  const c = compileRadio(parseTune(readFileSync(new URL('../music/neon-mile.txt', import.meta.url), 'utf8')));
  assert.equal(c.speed, 6);
  assert.deepEqual(c.steps, { before: 0, after: 192 });
  assert.deepEqual(c.credit, { title: 'NEON MILE', author: 'mselin, written with Claude Code', released: '2026 mselin' });
  const r = new Radio(c), round = 192 * 6, first = [];
  for (let f = 0; f < 2 * round; f++) {
    r.frame();
    assert.ok(r.pnote.every((n) => n === REST || n <= TOP_NOTE) && r.sid.every((b) => b >= 0 && b < 256), `frame ${f + 1}`);
    if (f < round) first.push(r.sid.slice());
    else assert.deepEqual(r.sid, first[f - round], `frame ${f + 1}: as a round before`);
  }
});
