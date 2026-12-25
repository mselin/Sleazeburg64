// SPDX-License-Identifier: GPL-2.0-or-later
// Tunes of our own, for the player in src/player.asm: compiles a tune, which is text, into the player's tables.
//
//   node tools/tune.mjs music/sunset.txt build/song-sunset.inc
//
// A tune file (music/*.txt) is text, a statement a line (a comment from a '#' at the start of a line or after a
// space, to its end: c#4 is a note):
//
//   title    SUNSET DRIVE              shown on screen with the copyright (music/README.md)
//   author   mselin, written with Claude Code
//   released 2026 mselin               the copyright: year and holder
//   speed    7                         frames a step (a sixteenth): 50 * 60 / 4 / 7 = 107 beats a minute
//   volume   15                        optional, 0-15 (15)
//   filter   cutoff=$300 res=8 voices=2 mode=lp      optional, set once: voices 1-3, modes lp bp hp
//   instrument lead ad=$09 sr=$a9 pw=$400 sweep=16 wave=41:12 41:0
//   pattern  bass                      the lines after it, up to the next statement, are its steps
//     @bass a-1 - a-2 - . . e-2 -
//   voice1   rest rest | lead lead+5   what each voice plays: patterns, transposed by semitones; the voice
//                                      starts again from '|' (or its start) once it is through
//   voice1+  lead-2                    (and more of its list)
//
// An instrument's wave is a list of ctrl:note, one a frame from the start of a note: ctrl as the SID's control
// register in hex (41 pulse, 21 sawtooth, 11 triangle, 81 noise; bit 0, the gate, is taken away while the
// voice is releasing), note a number of semitones above or below the note played, or =c-7 for that note
// whatever is played. The last stays, or the list goes round again from a '|' in it. pw is the pulse width
// (0-$fff), sweep a signed number added to it every frame. (slide is the car radio's: tools/radio.mjs.)
//
// A pattern's steps: a note (c-4 is middle C, c#4 the one above; a-4 is 440 Hz), '-' to hold the step
// before for another step, '.' to rest, '@name' to play the notes after it with that instrument. Every voice
// goes on for the same number of steps before its '|', and after it.
//
// Out: the tune as src/player.asm reads it (compile says what its bytes are), an .inc for 64tass.
//
// It goes in three steps, and they come in this order after main: parseTune reads the text, compile makes it bytes,
// and emit writes those for the assembler. Player, at the end, is a model of the player that tools/tune.test.mjs and
// the end-to-end tests check it against. tools/radio.mjs, for the car radio, reads its tunes and makes its patterns
// with these too (parseTune, sequence), but has a player of its own, and other tables for its instruments.
import { readFileSync, writeFileSync } from 'node:fs';

function main([source, out]) {
  const c = compile(parseTune(readFileSync(source, 'utf8')));
  writeFileSync(out, emit(c, source));
  const patterns = c.patterns.reduce((n, p) => n + p.length + 2, 0); // (each with its place in pat_lo and pat_hi)
  const size = c.orders.length + patterns + c.insts.length * 6 + c.wctrl.length * 2;
  console.log(`${out}: ${size} bytes of tune, ${duration(c)}`);
}

/** How long a compiled tune is, in words: before it goes round, and what goes round. */
export function duration({ steps: { before, after }, speed }) {
  const seconds = (steps) => (steps * speed) / 50;
  return `${seconds(before + after).toFixed(1)} s before it goes round (${seconds(after)} s of it again and again)`;
}

export const VOICES = 3;

// ---------- reading a tune file ----------

/**
 * Read a tune file: { title, author, released, speed, volume, filter (or null), instruments and patterns (by name),
 * voices (for each, its entries and the one it goes round from) }. What is wrong with it is said with its line.
 */
export function parseTune(text) {
  const tune = { volume: 15, filter: null, instruments: new Map(), patterns: new Map(), voices: [] };
  let pattern = null; // the one whose steps the lines are
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/(^|\s)#.*/, '').trim();
    if (!line) return;
    try {
      const [word, ...rest] = line.split(/\s+/);
      const isStep = /^(@|[a-g][-#][0-7]$|[-.]$)/i.test(word);
      if (!isStep) pattern = null;
      if (Object.hasOwn(STATEMENTS, word)) pattern = STATEMENTS[word](tune, rest, word) ?? null;
      else if (pattern) addSteps(pattern, [word, ...rest]);
      else throw new Error(`"${word}"?`);
    } catch (e) {
      throw new Error(`line ${i + 1}: ${e.message}`);
    }
  });
  for (const field of ['title', 'author', 'released', 'speed'])
    if (tune[field] === undefined) throw new Error(`no ${field}`);
  for (let v = 0; v < VOICES; v++) if (!tune.voices[v]?.entries.length) throw new Error(`nothing for voice${v + 1}`);
  return tune;
}

/** What each statement does with the words after it. A pattern gives back itself, for the steps that follow. */
const STATEMENTS = {
  title: credit,
  author: credit,
  released: credit,
  speed: setting(2, 255),
  volume: setting(0, 15),
  filter: addFilter,
  instrument: addInstrument,
  pattern: addPattern,
  voice1: addVoice, 'voice1+': addVoice,
  voice2: addVoice, 'voice2+': addVoice,
  voice3: addVoice, 'voice3+': addVoice,
};

function credit(tune, words, name) {
  tune[name] = words.join(' ');
}

function setting(lo, hi) {
  return (tune, [value], name) => {
    tune[name] = inRange(number(value, name), lo, hi, name);
  };
}

function addFilter(tune, words) {
  const a = Object.fromEntries(words.map((w) => w.split('=')).map(([k, ...v]) => [k, v.join('=')]));
  const mode = { lp: 1, bp: 2, hp: 4 }[a.mode ?? 'lp'];
  tune.filter = {
    cutoff: field(a, 'cutoff', 0, 0x7ff),
    res: field(a, 'res', 0, 15, '0'),
    voices: (a.voices ?? '').split(',').filter(Boolean).map((v) => inRange(number(v, 'voices'), 1, 3, 'a voice')),
    mode,
  };
  if (!mode) throw new Error(`mode ${a.mode}?`);
}

function addInstrument(tune, [name, ...words]) {
  // (A wave has spaces in it: a field goes on up to the next word with a '='.)
  const fields = words.join(' ').split(/\s+(?=\w+=)/);
  const a = Object.fromEntries(fields.map((f) => [f.slice(0, f.indexOf('=')), f.slice(f.indexOf('=') + 1)]));
  if (tune.instruments.has(name)) throw new Error(`a second instrument ${name}`);
  const { wave, loop } = parseWave(a.wave ?? '41:0');
  if (!wave.length || loop === wave.length) throw new Error(`instrument ${name}: its wave is empty`);
  tune.instruments.set(name, {
    name,
    ad: field(a, 'ad', 0, 255, '0'),
    sr: field(a, 'sr', 0, 255, '$f0'),
    pw: field(a, 'pw', 0, 0xfff, '$800'),
    sweep: field(a, 'sweep', -128, 127, '0'),
    slide: field(a, 'slide', -128, 127, '0'),
    wave,
    loop,
  });
}

/** A wave's entries, and which of them it goes round from (null: the last stays). */
function parseWave(text) {
  const wave = [];
  let loop = null;
  for (const entry of text.split(/\s+/)) {
    if (entry === '|') {
      loop = wave.length;
      continue;
    }
    const [ctrl, note] = entry.split(':');
    const absolute = note.startsWith('=');
    wave.push({
      ctrl: inRange(parseInt(ctrl, 16), 0, 0xfe, 'a wave control'),
      note: absolute ? noteNumber(note.slice(1)) : inRange(number(note, 'a wave note'), -63, 63, 'a wave note'),
      absolute,
    });
  }
  return { wave, loop };
}

function addPattern(tune, [name]) {
  if (tune.patterns.has(name)) throw new Error(`a second pattern ${name}`);
  const pattern = { name, steps: [] };
  tune.patterns.set(name, pattern);
  return pattern;
}
function addSteps(pattern, steps) {
  for (const step of steps) {
    if (!/^(@|[-.]$)/.test(step)) noteNumber(step); // (said here, with its line)
    pattern.steps.push(step);
  }
}

function addVoice(tune, items, word) {
  const v = Number(word[5]) - 1, more = word.endsWith('+');
  if (!more && tune.voices[v]) throw new Error(`a second ${word}`);
  if (more && !tune.voices[v]) throw new Error(`${word} before voice${v + 1}`);
  const list = more ? tune.voices[v] : { entries: [], loop: 0 };
  for (const item of items) {
    if (item === '|') {
      list.loop = list.entries.length;
      continue;
    }
    const m = /^([^+-]+)([+-]\d+)?$/.exec(item);
    if (!m) throw new Error(`"${item}" is not a pattern`);
    list.entries.push({ pattern: m[1], transpose: Number(m[2] ?? 0) });
  }
  tune.voices[v] = list;
}

/** The number field `name` of `a` has, `lo` to `hi`, or `usual` if it is not there. */
const field = (a, name, lo, hi, usual) => inRange(number(a[name] ?? usual, name), lo, hi, name);

/** The number in `text`, decimal or $hex, either with a minus. `what` says what it is for, in an error. */
const number = (text, what) => {
  const [, minus, hex] = /^(-?)\$([0-9a-f]+)$/i.exec(text) ?? [];
  const v = hex ? (minus ? -1 : 1) * parseInt(hex, 16) : Number(text);
  if (!Number.isInteger(v)) throw new Error(`${what}: "${text}" is not a number`);
  return v;
};
const inRange = (v, lo, hi, what) => {
  if (v < lo || v > hi) throw new Error(`${what} must be ${lo} to ${hi}, not ${v}`);
  return v;
};

// ---------- into the player's bytes ----------

/**
 * The tune in the player's bytes:
 *
 *   orders     each voice's list from ostart: a pattern's number ($00-$7f), a transposition from then on
 *              ($80-$bf: $a0 is none), or $ff and the index to go on from
 *   patterns   $00-$5e a note (with the transposition), $60 a rest, $80-$bf how many steps the notes and rests
 *              after it last (the low six bits, plus one), $c0-$df the instrument for the notes after it, $ff
 *              the end of the pattern
 *   instruments  ad, sr, pw (low, high), sweep, and where its wave starts
 *   wave       ctrl and note a frame: notes $00-$7f are added to the note played (seven bits, so $74 is -12),
 *              $80 + n is note n; ctrl $ff goes on from the entry its note names. Entry 0 is silence, where
 *              the voices start.
 */
export function compile(tune) {
  const instruments = [...tune.instruments.values()];
  const wctrl = [0, 0xff], wnote = [0x80, 0];
  const insts = instruments.map((ins) => {
    if (ins.slide) throw new Error(`instrument ${ins.name}: slide is for the car radio`);
    const start = wctrl.length;
    for (const w of ins.wave) {
      wctrl.push(w.ctrl);
      wnote.push(w.absolute ? 0x80 | w.note : w.note & 0x7f);
    }
    wctrl.push(0xff);
    wnote.push(ins.loop === null ? wctrl.length - 2 : start + ins.loop);
    return { ad: ins.ad, sr: ins.sr, pwl: ins.pw & 0xff, pwh: ins.pw >> 8, sweep: ins.sweep & 0xff, wave: start };
  });
  if (wctrl.length > 256) throw new Error('the instruments\' waves are longer than 256 frames');
  const f = tune.filter ?? { cutoff: 0, res: 0, voices: [], mode: 0 };
  return {
    speed: tune.speed,
    // The SID's registers $d415-$d418, as they are for the whole tune.
    filter: [f.cutoff & 7, f.cutoff >> 3, (f.res << 4) | f.voices.reduce((b, v) => b | (1 << (v - 1)), 0)],
    volume: (f.mode << 4) | tune.volume,
    ...sequence(tune),
    insts,
    wctrl,
    wnote,
    credit: { title: tune.title, author: tune.author, released: tune.released },
  };
}

/**
 * The tune's patterns and each voice's list of them, in bytes (as compile says), for both players: { ostart,
 * orders, patterns, steps: { before, after } }. Instruments are numbered as the tune lists them. With `ownRounds`
 * (the car radio's) each voice goes round on its own.
 */
export function sequence(tune, { ownRounds = false } = {}) {
  if (tune.instruments.size > 32) throw new Error('more than 32 instruments');
  const used = [...new Set(tune.voices.flatMap((v) => v.entries.map((e) => e.pattern)))];
  const patterns = used.map((name) => patternBytes(tune, name));
  const orders = [], ostart = [];
  const steps = tune.voices.map((voice, v) => {
    ostart.push(orders.length);
    addOrders(orders, tune, used, voice, `voice${v + 1}`);
    const length = (entries) => entries.reduce((n, e) => n + patternLength(tune.patterns.get(e.pattern)), 0);
    return { before: length(voice.entries.slice(0, voice.loop)), after: length(voice.entries.slice(voice.loop)) };
  });
  const [{ before }] = steps, after = roundLength(steps, ownRounds);
  if (orders.length > 256) throw new Error('the voices\' lists are longer than 256 bytes');
  return { ostart, orders, patterns, steps: { before, after } };
}

/**
 * The steps in the tune's round. Every voice must have as many, and before it: or with ownRounds, the longest round
 * is the tune's, and the others must go into it a whole number of times.
 */
function roundLength(steps, ownRounds) {
  const [first] = steps, after = ownRounds ? Math.max(...steps.map((s) => s.after)) : first.after;
  steps.forEach((s, v) => {
    if (s.before !== first.before || (ownRounds ? after % s.after : s.after !== after))
      throw new Error(`voice${v + 1} plays ${s.before} + ${s.after} steps, voice1 ${first.before} + ${first.after}`);
  });
  return after;
}

/** A pattern in bytes: a length and an instrument are only said where they change. */
function patternBytes(tune, name) {
  const pattern = tune.patterns.get(name);
  if (!pattern) throw new Error(`no pattern ${name}`);
  const bytes = [], instruments = [...tune.instruments.keys()];
  let steps = null, instrument = null;
  for (const e of events(pattern).flatMap(inLengths)) {
    if (e.steps > 64) throw new Error(`pattern ${name}: a note longer than 64 steps`);
    if (e.steps !== steps) bytes.push(0x80 | (e.steps - 1));
    steps = e.steps;
    if (e.note !== REST && e.instrument !== instrument) {
      instrument = e.instrument;
      const k = instruments.indexOf(instrument);
      if (k < 0) throw new Error(`pattern ${name}: no instrument ${instrument}`);
      bytes.push(0xc0 | k);
    }
    bytes.push(e.note);
  }
  bytes.push(0xff);
  if (bytes.length > 256) throw new Error(`pattern ${name} is longer than 256 bytes`);
  return bytes;
}

/** An event as the player's bytes can say it: 64 steps at most, so a longer rest is several. */
function inLengths(e) {
  if (e.note !== REST || e.steps <= 64) return [e];
  return [{ ...e, steps: 64 }, ...inLengths({ ...e, steps: e.steps - 64 })];
}

/** Adds a voice's list to the orders: its patterns, by their place in `used`, and each change of transposition. */
function addOrders(orders, tune, used, voice, where) {
  let transpose = 0, loopAt = null;
  voice.entries.forEach((entry, i) => {
    if (i === voice.loop) {
      loopAt = orders.length;
      transpose = null; // (say it again: it is reached from the end too)
    }
    if (entry.transpose !== transpose) {
      if (entry.transpose < -32 || entry.transpose > 31) throw new Error(`${where}: transposed ${entry.transpose}`);
      orders.push(0xa0 + entry.transpose);
      transpose = entry.transpose;
    }
    orders.push(used.indexOf(entry.pattern));
    checkNotes(tune, entry, where);
  });
  if (loopAt === null) throw new Error(`${where}: nothing after its '|'`);
  orders.push(0xff, loopAt);
}

/** Refuses an entry of a voice's list that plays a note, in its wave too, that the player cannot. */
function checkNotes(tune, { pattern, transpose }, where) {
  for (const e of events(tune.patterns.get(pattern))) {
    if (e.note === REST) continue;
    const note = e.note + transpose, { wave } = tune.instruments.get(e.instrument);
    for (const n of [note, ...wave.map((w) => (w.absolute ? w.note : note + w.note))])
      if (n < 0 || n > TOP_NOTE)
        throw new Error(`${where}: ${pattern}${transpose || ''} plays note ${n}, out of range`);
  }
}

/** A pattern's events: { note (REST for a rest), instrument, steps }. */
function events(pattern) {
  const out = [];
  let instrument = null;
  for (const step of pattern.steps) {
    if (step.startsWith('@')) {
      instrument = step.slice(1);
      continue;
    }
    if (step === '-') {
      if (!out.length) throw new Error(`pattern ${pattern.name} starts by holding a step it does not have`);
      out.at(-1).steps++;
      continue;
    }
    if (step === '.') {
      if (out.length && out.at(-1).note === REST) out.at(-1).steps++;
      else out.push({ note: REST, instrument, steps: 1 });
      continue;
    }
    if (instrument === null) throw new Error(`pattern ${pattern.name}: a note before any @instrument`);
    out.push({ note: noteNumber(step), instrument, steps: 1 });
  }
  return out;
}
const patternLength = (pattern) => events(pattern).reduce((n, e) => n + e.steps, 0);


// ---------- notes ----------
// Notes are numbered by semitone, from c-0 up.

export const PAL_CLOCK = 985248; // the SID's, in Hz
export const TOP_NOTE = 94; // a#7: the highest the player's sixteen bits of frequency reach
export const REST = 0x60; // in a pattern's bytes, a rest
const NAMES = ['c-', 'c#', 'd-', 'd#', 'e-', 'f-', 'f#', 'g-', 'g#', 'a-', 'a#', 'b-'];

/** c-0 is 0, c-4 (middle C) 48, a-4 (440 Hz) 57. */
export function noteNumber(name) {
  const m = /^([a-g][-#])([0-7])$/.exec(name.toLowerCase());
  const k = m && NAMES.indexOf(m[1]);
  if (!m || k < 0) throw new Error(`"${name}" is not a note`);
  const n = Number(m[2]) * 12 + k;
  if (n > TOP_NOTE) throw new Error(`${name} is higher than the player can play (a#7)`);
  return n;
}
export const noteName = (n) => NAMES[n % 12] + Math.floor(n / 12);

/**
 * What the player puts in the SID's frequency registers for a note: the octave from b-6 to a#7 (TABLE), halved
 * for each octave down. (From b-6, not c-7, so that b-7, which would not fit in sixteen bits, is not needed.)
 */
export const TABLE = Array.from({ length: 12 }, (_, i) => {
  const hz = 440 * 2 ** ((83 + i - 57) / 12);
  return Math.round((hz * 2 ** 24) / PAL_CLOCK);
});
export function frequency(n) {
  const m = n + 1;
  return TABLE[m % 12] >> (7 - Math.floor(m / 12));
}

// ---------- the .inc ----------

/** The .inc src/player.asm is assembled with: the tune's constants and tables. */
export function emit(c, source) {
  const field = (name) => c.insts.map((i) => i[name]);
  return [
    `; ${c.credit.title}, by ${c.credit.author}. Copyright (C) ${c.credit.released}.`,
    `; Made by tools/tune.mjs from ${source}: change that, not this.`,
    `${label('SPEED')}= ${c.speed}`,
    `${label('VOLUME')}= ${hexByte(c.volume)}`,
    `${label('f_regs')}.byte ${c.filter.join(', ')}`,
    `${label('ostart')}.byte ${c.ostart.join(', ')}`,
    `${label('orders')}`,
    bytes(c.orders),
    `${label('pat_lo')}.byte ${c.patterns.map((_, i) => `<pattern${i}`).join(', ')}`,
    `${label('pat_hi')}.byte ${c.patterns.map((_, i) => `>pattern${i}`).join(', ')}`,
    ...c.patterns.flatMap((p, i) => [`${label('pattern' + i)}`, bytes(p)]),
    ...['ad', 'sr', 'pwl', 'pwh', 'sweep', 'wave'].flatMap((name) => [`${label('i_' + name)}`, bytes(field(name))]),
    `${label('w_ctrl')}`,
    bytes(c.wctrl),
    `${label('w_note')}`,
    bytes(c.wnote),
    ...frequencyTables('f', TABLE),
    '',
  ].join('\n');
}

export const bytes = (list) => {
  const lines = [];
  for (let i = 0; i < list.length; i += 16)
    lines.push('                .byte ' + list.slice(i, i + 16).map(hexByte).join(', '));
  return lines.join('\n');
};
export const hexByte = (b) => '$' + b.toString(16).padStart(2, '0');
export const label = (name) => name.padEnd(16);

/** Frequencies as the players read them, low bytes and high bytes: the tables `name`_lo and `name`_hi. */
export const frequencyTables = (name, frequencies) => [
  `${label(`${name}_lo`)}.byte ${frequencies.map((f) => hexByte(f & 255)).join(', ')}`,
  `${label(`${name}_hi`)}.byte ${frequencies.map((f) => hexByte(f >> 8)).join(', ')}`,
];

// ---------- the model of the player ----------

/**
 * The player, as src/player.asm does it, a frame at a time: sid holds what it has written to the SID's 25
 * registers. Its variables have the same names as the player's.
 */
export class Player {
  constructor(c) {
    this.c = c;
    this.sid = new Array(25).fill(0);
    this.sid[0x15] = c.filter[0];
    this.sid[0x16] = c.filter[1];
    this.sid[0x17] = c.filter[2];
    this.sid[0x18] = c.volume;
    this.tick = 0;
    this.frame = 0;
    const v3 = (x) => new Array(VOICES).fill(x);
    Object.assign(this, {
      opos: [...c.ostart], ppos: v3(0), pat: v3(0), trans: v3(0), inst: v3(0), dur: v3(0), left: v3(1),
      pnote: v3(0), note: v3(0), ins: v3(0), wpos: v3(0), gate: v3(0xfe), pw: v3(0),
    });
    for (let x = 0; x < VOICES; x++) {
      this.nextPattern(x);
      this.readEvent(x);
    }
  }

  nextPattern(x) {
    const { orders } = this.c;
    for (;;) {
      const b = orders[this.opos[x]++];
      if (b === 0xff) this.opos[x] = orders[this.opos[x]];
      else if (b >= 0x80) this.trans[x] = (b + 0x60) & 0xff;
      else {
        this.pat[x] = b;
        this.ppos[x] = 0;
        return;
      }
    }
  }

  readEvent(x) {
    for (;;) {
      const b = this.c.patterns[this.pat[x]][this.ppos[x]];
      this.ppos[x] = (this.ppos[x] + 1) & 0xff;
      if (b === 0xff) this.nextPattern(x);
      else if (b >= 0xc0) this.inst[x] = b & 0x1f;
      else if (b >= 0x80) this.dur[x] = (b & 0x3f) + 1;
      else {
        this.pnote[x] = b === REST ? REST : (b + this.trans[x]) & 0xff;
        return;
      }
    }
  }

  /** One frame. */
  play() {
    const { c, sid } = this;
    this.frame = (this.frame + 1) & 0xffff;
    if (this.tick === 0) { // a step's first frame: the notes read ahead start
      for (let x = VOICES - 1; x >= 0; x--) {
        if (--this.left[x]) continue;
        this.left[x] = this.dur[x];
        if (this.pnote[x] === REST) {
          this.gate[x] = 0xfe;
          continue;
        }
        const i = c.insts[(this.ins[x] = this.inst[x])];
        this.note[x] = this.pnote[x];
        this.wpos[x] = i.wave;
        this.pw[x] = (i.pwh << 8) | i.pwl;
        sid[7 * x + 6] = i.sr;
        sid[7 * x + 5] = i.ad;
        this.gate[x] = 0xff;
      }
      this.tick = c.speed;
    }
    if (--this.tick === 0) { // its last: what comes next is read, for the voices whose note is over
      for (let x = VOICES - 1; x >= 0; x--) {
        if (this.left[x] !== 1) continue;
        this.readEvent(x);
        if (this.pnote[x] === REST) continue;
        this.gate[x] = 0xfe; // hard restart: the gate off and the envelope quick, the frame before a note
        sid[7 * x + 5] = 0;
        sid[7 * x + 6] = 0;
      }
    }
    for (let x = VOICES - 1; x >= 0; x--) { // every frame: the waves go on, and the pulse sweeps
      let y = this.wpos[x];
      if (c.wctrl[y] === 0xff) y = c.wnote[y];
      const ctrl = c.wctrl[y] & this.gate[x], n = c.wnote[y];
      this.wpos[x] = y + 1;
      const f = frequency(n & 0x80 ? n & 0x7f : (n + this.note[x]) & 0x7f);
      sid[7 * x] = f & 0xff;
      sid[7 * x + 1] = f >> 8;
      sid[7 * x + 2] = this.pw[x] & 0xff;
      sid[7 * x + 3] = this.pw[x] >> 8;
      sid[7 * x + 4] = ctrl;
      const sweep = c.insts[this.ins[x]].sweep;
      this.pw[x] = (this.pw[x] + sweep - (sweep & 0x80 ? 0x100 : 0)) & 0xffff;
    }
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/.*\//, ''))) main(process.argv.slice(2));
