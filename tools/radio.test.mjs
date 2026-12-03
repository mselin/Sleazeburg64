// SPDX-License-Identifier: GPL-2.0-or-later
// Tests of tools/radio.mjs: what the car radio will not play, voices going round on their own, the bytes and
// variables it emits, and its model's timing (hard restart, waves, slide), its sharing of the SID with the
// game's sounds, on foot and near the bottom interrupt, worked out by hand here; and Sleazeburg128's: its
// stations, each tune's length, what it emits for RAM bank 1 and the dial, and the models of both. The 6502 is
// held to the models in tests/e2e/radio.test.mjs and tests/e2e/radio128.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BOTTOM, BUSY, Bank1, Dial, KEY, MINUTE, MOST, NOTE_FREQS, PAUSED, PW, READ, RESTORE, Radio, Radio128, SKIP, VARS,
  compileRadio, emitBank1, emitDial, emitRadio, newSid, parseStations, spare, tuneLength,
} from './radio.mjs';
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

test('SKIP is the fewest lines before the bottom interrupt that leave a frame of the radio room in front of it', () => {
  // From the end of line 224 the lines 225-249 are left, less the panel's bad lines 231, 239 and 247.
  assert.equal(spare(224), 25 * 63 - 3 * 43);
  assert.equal(spare(BOTTOM - 1), 0);
  assert.ok(spare(BOTTOM - SKIP - 1) >= MOST - READ, `from line ${BOTTOM - SKIP - 1}, the last it plays from`);
  assert.ok(spare(BOTTOM - SKIP) < MOST - READ, `from line ${BOTTOM - SKIP}, the first it holds on`);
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

// ---------- Sleazeburg128 ----------

/** Stations from a list and tune files given here (name: body after the head, title from the name). */
function stations(list, files) {
  return parseStations(list, (name) => {
    if (!(name in files)) throw new Error(`no ${name}`);
    return `title ${name.replace('.txt', '').toUpperCase()}\nauthor A\nreleased 2026 B\n${files[name]}`;
  });
}
// Tunes of 4 steps at speed 3 (12 frames a round: a minute is 250 of them), of 2 + 4 and of 4 at speed 30.
const tunes = {
  'one.txt': good + voices,
  'two.txt': 'speed 3\ninstrument sq\npattern a\n  @sq e-4 f-4\npattern b\n  . .\npattern p\n  @sq c-4 - d-4 .\nvoice1 a | p\nvoice2 b | p\nvoice3 b | p\n',
  'three.txt': good.replace('speed 3', 'speed 30').replace('d-4', 'g-4') + voices,
};
const LIST = 'station first fm  # a comment\ntune one.txt\ntune two.txt\n\nstation second\ntune three.txt\n';

test('Sleazeburg128\'s stations: each with its tunes, and what the panel can\'t show is said', () => {
  const st = stations(LIST, tunes);
  assert.deepEqual(st.map((s) => [s.name, s.tunes.map((t) => t.file)]), [['FIRST FM', ['one.txt', 'two.txt']], ['SECOND', ['three.txt']]]);
  assert.equal(st[0].tunes[1].c.credit.title, 'TWO');
  const wrong = [
    ['tune one.txt\n', /stations line 1: a tune before any station/],
    ['station a\ntune one.txt\nstation b\n', /station B: no tunes/],
    ['', /no stations/],
    ['station a\nplay one.txt\n', /stations line 2: what is 'play'\?/],
    ['station\n', /stations line 1: a station needs a name/],
    ['station a\ntune nine.txt\n', /stations line 2: nine\.txt: no nine\.txt/],
    ['station a\ntune bad.txt\n', /stations line 2: bad\.txt: the car radio has no filter/],
    ['station ' + 'x'.repeat(30) + '\ntune one.txt\n', /'RADIO X{30}: ONE' is longer than the panel's 40/],
    ['station a~b\ntune one.txt\n', /station A~B: 'RADIO A~B: ONE': the font has no '~'/],
  ];
  const files = { ...tunes, 'bad.txt': 'filter cutoff=$300 res=8 voices=2 mode=lp\n' + good + voices };
  for (const [list, error] of wrong) assert.throws(() => stations(list, files), error, list);
  assert.doesNotThrow(() => stations('station ' + 'x'.repeat(29) + '\ntune one.txt\n', tunes));
});

test('a tune\'s length: the fewest of its rounds that last a minute, from the start, as the radio counts', () => {
  const [[one, two], [three]] = stations(LIST, tunes).map((s) => s.tunes.map((t) => t.c));
  assert.equal(MINUTE, 3000);
  assert.equal(tuneLength(one), 3000); // 250 rounds of 12 frames
  assert.deepEqual(two.steps, { before: 2, after: 4 });
  assert.equal(tuneLength(two), (2 + 4 * 250) * 3); // the start, then rounds: 3006
  assert.equal(tuneLength(three), 3000); // 25 rounds of 120
  // More than a page is fine in bank 1 (not on the C64); more than src/bank1.asm counts is not.
  const long = Array.from({ length: 12 }, (_, i) => `pattern q${i}\n  @sq ${'c-4 d-4 '.repeat(8)}\n`).join('');
  const big = good + long + 'voice1 ' + Array.from({ length: 12 }, (_, i) => `q${i}`).join(' ') + '\nvoice2 q0\nvoice3 q0\n';
  assert.ok(compileRadio(parseTune(head + big), { page: false }).size + VARS > 256);
  const twice = Array.from({ length: 24 }, (_, i) => `q${i % 12}`).join(' ');
  const slow = compileRadio(parseTune(head + big.replace('speed 3', 'speed 171').replace(/^voice1 .*$/m, `voice1 ${twice}`)), { page: false });
  assert.throws(() => tuneLength(slow), /T is longer than src\/bank1\.asm counts/); // 384 steps of 171 frames: 65664
  const most = compileRadio(parseTune(head + big.replace('speed 3', 'speed 170').replace(/^voice1 .*$/m, `voice1 ${twice}`)), { page: false });
  assert.equal(tuneLength(most), 65280);
});

test('what Sleazeburg128\'s radio emits: every tune with its player in bank 1, the panel\'s texts in bank 0', () => {
  const st = stations(LIST, tunes);
  const inc = emitBank1(st, 'stations.txt');
  assert.match(inc, /^; Sleazeburg128's radio: its tunes, in RAM bank 1\. Made by tools\/radio\.mjs from stations\.txt/);
  assert.match(inc, /^TUNES +=  ?3$/m);
  assert.equal(inc.match(/^ +\.include "radio-player\.asm"$/gm).length, 3);
  assert.equal(inc.match(/^voff /gm).length, 1, 'one copy of the tables every player reads');
  // Every note's frequency, as the player in bank 1 reads it (by the note and the 1 added), is what the
  // C64's player works out by octaves, for every note a tune can play.
  const bytesOf = (name) => inc.match(new RegExp(`^${name} +\\.byte (.*)$`, 'm'))[1].split(', ').map((b) => parseInt(b.slice(1), 16));
  const [lo, hi] = [bytesOf('n_lo'), bytesOf('n_hi')];
  assert.equal(lo.length, 128);
  assert.deepEqual(lo.map((l, a) => l | (hi[a] << 8)), NOTE_FREQS);
  const [flo, fhi] = [bytesOf('f_lo'), bytesOf('f_hi')];
  for (let a = 1; a <= TOP_NOTE + 1; a++) {
    assert.equal(NOTE_FREQS[a], (flo[a % 12] | (fhi[a % 12] << 8)) >> (7 - Math.floor(a / 12)), `note ${a - 1}`);
    assert.equal(NOTE_FREQS[a], frequency(a - 1));
  }
  for (const [i, t] of st.flatMap((s) => s.tunes).entries()) {
    const block = inc.slice(inc.indexOf(`tune${i} `), inc.indexOf('.bend', inc.indexOf(`tune${i} `)));
    assert.match(block, new RegExp(`; ${t.file}: ${(t.length / 50).toFixed(1)} s\\n; ${t.c.credit.title}, by A\\. Copyright \\(C\\) 2026 B\\.`));
    const start = block.match(/^start +\.byte (.*)$/m)[1].split(', ').map(Number);
    const vars = [...block.slice(block.indexOf('; The player'), block.search(/^start /m)).matchAll(/\.byte (.*)/g)].flatMap((m) => m[1].split(', ').map(Number));
    assert.equal(start.length, VARS);
    assert.deepEqual(start, vars, `tune ${i}: start is the variables as they start`);
    assert.match(block, new RegExp(`^credit +\\.text "${t.c.credit.title}, by A\\. Copyright \\(C\\) 2026 B\\."$`, 'm'));
  }
  assert.match(inc, /^plays_lo +\.byte <tune0\.play, <tune1\.play, <tune2\.play$/m);
  assert.match(inc, /^resets_hi +\.byte >tune0\.reset, >tune1\.reset, >tune2\.reset$/m);
  assert.match(inc, /^lengths_lo +\.byte \$b8, \$be, \$b8$/m); // 3000, 3006, 3000
  assert.match(inc, /^lengths_hi +\.byte \$0b, \$0b, \$0b$/m);
  const quoted = stations('station a\ntune q.txt\n', { 'q.txt': good + voices });
  quoted[0].tunes[0].c.credit.author = 'the "Q"';
  assert.match(emitBank1(quoted, 's'), /\.text "Q, by the ""Q""\. Copyright/);
  quoted[0].tunes[0].c.credit.author = 'Ä';
  assert.throws(() => emitBank1(quoted, 's'), /only printable ASCII in a credit/);

  const dial = emitDial(st, 'stations.txt');
  assert.match(dial, /^STATIONS +=  ?2$/m);
  assert.match(dial, /^first +\.byte 0, 2, 3 /m);
  assert.match(dial, /^now +\.byte 0, 2 /m);
  const code = (s) => [...s].map((ch) => (ch >= 'A' && ch <= 'Z' ? ch.charCodeAt(0) - 64 : ch.charCodeAt(0)));
  const texts = [...code('RADIO FIRST FM: '), 255, ...code('RADIO SECOND: '), 255, ...code('ONE'), 255, ...code('TWO'), 255, ...code('THREE'), 255];
  const bytes = [...dial.slice(dial.indexOf('texts')).matchAll(/^ +\.byte (.*)$/gm)].flatMap((m) => m[1].split(',').map((b) => Number(b.trim().replace('$', '0x'))));
  assert.deepEqual(bytes, texts);
  assert.match(dial, /^name_at +\.byte 0, 17 /m);
  assert.match(dial, /^title_at +\.byte 32, 36, 40 /m);
  const many = 'station a\n' + Array.from({ length: 12 }, (_, i) => `tune t${i}.txt\n`).join('');
  const titles = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`t${i}.txt`, good + voices]));
  assert.doesNotThrow(() => emitDial(stations(many, titles), 's'));
  for (const t of stations(many, titles)[0].tunes) t.c.credit.title = 'X'.repeat(20);
  assert.throws(() => emitDial(stations(many, titles).map((s) => ({ ...s, tunes: s.tunes.map((t) => ({ ...t, c: { ...t.c, credit: { ...t.c.credit, title: 'X'.repeat(20) } } })) })), 's'),
    /the panel's texts are 2\d\d bytes, more than a page/);
});

test('Sleazeburg128\'s bank 1: a new tune from its start after a hard restart, held, counted, ended and begun again', () => {
  const st = stations(LIST, tunes);
  const all = st.flatMap((s) => s.tunes);
  const b = new Bank1(all);
  // The first frame of a tune is held: every gate off, every envelope quick.
  assert.equal(b.frame(0, 0), 0);
  for (let v = 0; v < 3; v++) assert.deepEqual([b.sid[7 * v + 4], b.sid[7 * v + 5], b.sid[7 * v + 6]], [0, 0, 0], `voice ${v + 1}`);
  // Then it plays as the C64's radio from its start, frame for frame.
  const r = new Radio(all[0].c);
  for (let f = 1; f <= 40; f++) {
    assert.equal(b.frame(0, 0), 0, `frame ${f}`);
    r.frame();
    assert.deepEqual(b.sid, r.sid, `frame ${f}`);
  }
  // Held (on foot, the music off) it does not count; a sound's voice is the sound's, and counts.
  assert.equal(b.count, all[0].length - 40);
  b.frame(0, PAUSED);
  assert.equal(b.count, all[0].length - 40);
  b.frame(0, BUSY[1]);
  for (const [reg, value] of Object.entries(RESTORE[1])) assert.equal(b.sid[reg], value);
  assert.equal(b.count, all[0].length - 41);
  // It ends after as many frames as its length, not held: the last of them plays.
  let played = 41;
  while (b.frame(0, 0) === 0) played++;
  assert.equal(played + 1, all[0].length, 'its last frame: ended');
  assert.deepEqual([b.count, b.current], [0, 0xff]);
  // Even the same tune then begins again, with a held frame.
  assert.equal(b.frame(0, 0), 0);
  assert.equal(b.count, all[0].length);
  assert.deepEqual([b.sid[4], b.sid[5], b.sid[6]], [0, 0, 0]);
  // Another tune: from its start, whatever the last was doing.
  b.frame(2, 0);
  assert.equal(b.count, all[2].length);
  const three = new Radio(all[2].c);
  for (let f = 1; f <= 40; f++) {
    b.frame(2, 0);
    three.frame();
    assert.deepEqual(b.sid, three.sid, `tune 3, frame ${f}`);
  }
  assert.deepEqual(newSid().filter((_, i) => i < 21 && (i % 7 === 2 || i % 7 === 3)), [0, 8, 0, 8, 0, 8]);
});

test('Sleazeburg128\'s dial: R the next station, N its next tune, M the music; a tune that ends goes to the next', () => {
  const st = stations(LIST, tunes);
  const d = new Dial(st);
  assert.deepEqual([d.station, d.tune, d.off, d.panel()], [0, 0, 0, 'RADIO FIRST FM: ONE']);
  assert.equal(d.panel(true), null, 'on foot: the election fund');
  d.press(KEY.N);
  assert.deepEqual([d.station, d.tune, d.panel()], [0, 1, 'RADIO FIRST FM: TWO']);
  d.press(KEY.R);
  assert.deepEqual([d.station, d.tune, d.panel()], [1, 2, 'RADIO SECOND: THREE']);
  d.press(KEY.N);
  assert.deepEqual([d.station, d.tune], [1, 2], 'round to the station\'s first');
  d.press(KEY.R);
  assert.deepEqual([d.station, d.tune], [0, 1], 'each station keeps its tune');
  d.press(KEY.N);
  assert.equal(d.tune, 0);
  d.press(KEY.M);
  assert.deepEqual([d.off, d.panel(), d.flags()], [1, null, PAUSED]);
  d.press(KEY.M | KEY.R | KEY.N); // M, then R, then N
  assert.deepEqual([d.off, d.station, d.tune], [0, 1, 2]);
  assert.equal(d.flags({ foot: true, busy: [true, false, true] }), PAUSED | BUSY[0] | BUSY[2]);
  assert.equal(d.flags({ busy: [false, true, false] }), BUSY[1]);
  assert.deepEqual(KEY, { R: 0x02, M: 0x10, N: 0x80 });

  // The whole radio: tune one ends and two begins, held a frame; a station changed starts its tune from the start.
  const radio = new Radio128(st);
  const one = st[0].tunes[0].length;
  for (let f = 0; f <= one; f++) radio.frame(); // (the first held)
  assert.deepEqual([radio.dial.tune, radio.bank1.current, radio.bank1.count], [1, 0xff, 0], 'ended, and the dial on');
  radio.frame();
  assert.deepEqual([radio.dial.tune, radio.bank1.current, radio.bank1.count], [1, 1, st[0].tunes[1].length]);
  for (let f = 0; f < 10; f++) radio.frame({ foot: true });
  assert.equal(radio.bank1.count, st[0].tunes[1].length, 'on foot it holds');
  radio.frame({ keys: KEY.R });
  assert.deepEqual([radio.dial.station, radio.bank1.current, radio.bank1.count], [1, 2, st[1].tunes[0].length]);
  radio.frame({ keys: KEY.R });
  assert.deepEqual([radio.dial.station, radio.bank1.current, radio.bank1.count], [0, 1, st[0].tunes[1].length], 'from its start again');
});
