// SPDX-License-Identifier: GPL-2.0-or-later
// Tunes of our own, for the player in src/player.asm.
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
// Out: the tune as src/player.asm reads it (see there for its bytes), an .inc for 64tass. Player is a model
// of the player that tools/tune.test.mjs and the end-to-end tests check it against.
import { readFileSync, writeFileSync } from 'node:fs';

export const PAL_CLOCK = 985248;
export const VOICES = 3;
export const TOP_NOTE = 94; // a#7: the highest the player's sixteen bits of frequency reach
export const REST = 0x60;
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
export const TABLE = Array.from({ length: 12 }, (_, i) => Math.round(440 * 2 ** ((83 + i - 57) / 12) * 2 ** 24 / PAL_CLOCK));
export function frequency(n) {
  const m = n + 1;
  return TABLE[m % 12] >> (7 - Math.floor(m / 12));
}

const number = (text, what) => {
  const v = /^-?\$[0-9a-f]+$/i.test(text) ? (text[0] === '-' ? -parseInt(text.slice(2), 16) : parseInt(text.slice(1), 16)) : Number(text);
  if (!Number.isInteger(v)) throw new Error(`${what}: "${text}" is not a number`);
  return v;
};
const inRange = (v, lo, hi, what) => {
  if (v < lo || v > hi) throw new Error(`${what} must be ${lo} to ${hi}, not ${v}`);
  return v;
};

/** Read a tune file. */
export function parseTune(text) {
  const tune = { volume: 15, filter: null, instruments: new Map(), patterns: new Map(), voices: [] };
  let pattern = null;
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/(^|\s)#.*/, '').trim();
    if (!line) return;
    const where = `line ${i + 1}`;
    try {
      const [word, ...rest] = line.split(/\s+/);
      const args = () => Object.fromEntries(rest.map((a) => a.split('=')).map(([k, ...v]) => [k, v.join('=')]));
      if (!/^(@|[a-g][-#][0-7]$|[-.]$)/i.test(word)) pattern = null;
      if (['title', 'author', 'released'].includes(word)) tune[word] = rest.join(' ');
      else if (word === 'speed') tune.speed = inRange(number(rest[0], 'speed'), 2, 255, 'speed');
      else if (word === 'volume') tune.volume = inRange(number(rest[0], 'volume'), 0, 15, 'volume');
      else if (word === 'filter') {
        const a = args();
        tune.filter = {
          cutoff: inRange(number(a.cutoff, 'cutoff'), 0, 0x7ff, 'cutoff'),
          res: inRange(number(a.res ?? '0', 'res'), 0, 15, 'res'),
          voices: (a.voices ?? '').split(',').filter(Boolean).map((v) => inRange(number(v, 'voices'), 1, 3, 'a voice')),
          mode: { lp: 1, bp: 2, hp: 4 }[a.mode ?? 'lp'] ?? (() => { throw new Error(`mode ${a.mode}?`); })(),
        };
      } else if (word === 'instrument') {
        const [name, ...fields] = rest;
        const a = Object.fromEntries(fields.join(' ').split(/\s+(?=\w+=)/).map((f) => [f.slice(0, f.indexOf('=')), f.slice(f.indexOf('=') + 1)]));
        if (tune.instruments.has(name)) throw new Error(`a second instrument ${name}`);
        const wave = [];
        let loop = null;
        for (const entry of (a.wave ?? '41:0').split(/\s+/)) {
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
        if (!wave.length || loop === wave.length) throw new Error(`instrument ${name}: its wave is empty`);
        tune.instruments.set(name, {
          name,
          ad: inRange(number(a.ad ?? '0', 'ad'), 0, 255, 'ad'),
          sr: inRange(number(a.sr ?? '$f0', 'sr'), 0, 255, 'sr'),
          pw: inRange(number(a.pw ?? '$800', 'pw'), 0, 0xfff, 'pw'),
          sweep: inRange(number(a.sweep ?? '0', 'sweep'), -128, 127, 'sweep'),
          slide: inRange(number(a.slide ?? '0', 'slide'), -128, 127, 'slide'),
          wave,
          loop,
        });
      } else if (word === 'pattern') {
        if (tune.patterns.has(rest[0])) throw new Error(`a second pattern ${rest[0]}`);
        pattern = { name: rest[0], steps: [] };
        tune.patterns.set(rest[0], pattern);
      } else if (/^voice[1-3]\+?$/.test(word)) {
        const v = Number(word[5]) - 1, more = word.endsWith('+');
        if (!more && tune.voices[v]) throw new Error(`a second ${word}`);
        if (more && !tune.voices[v]) throw new Error(`${word} before voice${v + 1}`);
        const list = more ? tune.voices[v] : { entries: [], loop: 0 };
        for (const item of rest) {
          if (item === '|') {
            list.loop = list.entries.length;
            continue;
          }
          const m = /^([^+-]+)([+-]\d+)?$/.exec(item);
          if (!m) throw new Error(`"${item}" is not a pattern`);
          list.entries.push({ pattern: m[1], transpose: Number(m[2] ?? 0) });
        }
        tune.voices[v] = list;
      } else if (pattern) {
        for (const step of line.split(/\s+/)) {
          if (!/^(@|[-.]$)/.test(step)) noteNumber(step); // (said here, with its line)
          pattern.steps.push(step);
        }
      } else throw new Error(`"${word}"?`);
    } catch (e) {
      throw new Error(`${where}: ${e.message}`);
    }
  });
  for (const field of ['title', 'author', 'released', 'speed'])
    if (tune[field] === undefined) throw new Error(`no ${field}`);
  for (let v = 0; v < VOICES; v++) if (!tune.voices[v]?.entries.length) throw new Error(`nothing for voice${v + 1}`);
  return tune;
}

/** A pattern's events: { note (REST for a rest), instrument, steps }. */
export function events(pattern) {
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
const length = (pattern) => events(pattern).reduce((n, e) => n + e.steps, 0);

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
  const f = tune.filter;
  return {
    speed: tune.speed,
    filter: f ? [f.cutoff & 7, f.cutoff >> 3, (f.res << 4) | f.voices.reduce((b, v) => b | (1 << (v - 1)), 0)] : [0, 0, 0],
    volume: ((f ? f.mode : 0) << 4) | tune.volume,
    ...sequence(tune),
    insts,
    wctrl,
    wnote,
    credit: { title: tune.title, author: tune.author, released: tune.released },
  };
}

/**
 * The tune's patterns and each voice's list of them, in bytes (as compile says), for both players: { ostart,
 * orders, patterns, steps: { before, after } }. Instruments are numbered as the tune lists them.
 */
export function sequence(tune, { ownRounds = false } = {}) {
  const instruments = [...tune.instruments.values()];
  if (instruments.length > 32) throw new Error('more than 32 instruments');
  const used = [...new Set(tune.voices.flatMap((v) => v.entries.map((e) => e.pattern)))];
  const patterns = used.map((name) => {
    const pattern = tune.patterns.get(name);
    if (!pattern) throw new Error(`no pattern ${name}`);
    const bytes = [];
    let steps = null, instrument = null;
    for (const e of events(pattern)) {
      for (let left = e.steps; left > 0;) {
        const now = Math.min(left, 64);
        if (now < left && e.note !== REST) throw new Error(`pattern ${name}: a note longer than 64 steps`);
        if (now !== steps) bytes.push(0x80 | (now - 1));
        steps = now;
        if (e.note !== REST && e.instrument !== instrument) {
          const k = instruments.findIndex((ins) => ins.name === e.instrument);
          if (k < 0) throw new Error(`pattern ${name}: no instrument ${e.instrument}`);
          bytes.push(0xc0 | k);
          instrument = e.instrument;
        }
        bytes.push(e.note === REST ? REST : e.note);
        left -= now;
      }
    }
    bytes.push(0xff);
    if (bytes.length > 256) throw new Error(`pattern ${name} is longer than 256 bytes`);
    return bytes;
  });
  const orders = [], ostart = [];
  const steps = tune.voices.map((voice, v) => {
    ostart.push(orders.length);
    let transpose = 0, before = 0, after = 0, loopAt = null;
    voice.entries.forEach((entry, i) => {
      if (i === voice.loop) {
        loopAt = orders.length;
        transpose = null; // (say it again: it is reached from the end too)
      }
      if (entry.transpose !== transpose) {
        if (entry.transpose < -32 || entry.transpose > 31) throw new Error(`voice${v + 1}: transposed ${entry.transpose}`);
        orders.push(0xa0 + entry.transpose);
        transpose = entry.transpose;
      }
      orders.push(used.indexOf(entry.pattern));
      const pattern = tune.patterns.get(entry.pattern);
      for (const e of events(pattern)) {
        if (e.note === REST) continue;
        const ins = tune.instruments.get(e.instrument);
        for (const n of [e.note + entry.transpose, ...ins.wave.map((w) => (w.absolute ? w.note : e.note + entry.transpose + w.note))])
          if (n < 0 || n > TOP_NOTE) throw new Error(`voice${v + 1}: ${entry.pattern}${entry.transpose ? entry.transpose : ''} plays note ${n}, out of range`);
      }
      if (i < voice.loop) before += length(pattern);
      else after += length(pattern);
    });
    if (loopAt === null) throw new Error(`voice${v + 1}: nothing after its '|'`);
    orders.push(0xff, loopAt);
    return { before, after };
  });
  // Each voice goes round on its own with ownRounds (the car radio's), and the longest round is the tune's: the
  // others must go into it a whole number of times.
  const after = ownRounds ? Math.max(...steps.map((s) => s.after)) : steps[0].after;
  for (let v = 0; v < VOICES; v++)
    if (steps[v].before !== steps[0].before || (ownRounds ? after % steps[v].after : steps[v].after !== after))
      throw new Error(`voice${v + 1} plays ${steps[v].before} + ${steps[v].after} steps, voice1 ${steps[0].before} + ${steps[0].after}`);
  if (orders.length > 256) throw new Error('the voices\' lists are longer than 256 bytes');
  return { ostart, orders, patterns, steps: { before: steps[0].before, after } };
}

export const bytes = (list) => {
  const lines = [];
  for (let i = 0; i < list.length; i += 16) lines.push('                .byte ' + list.slice(i, i + 16).map((b) => '$' + b.toString(16).padStart(2, '0')).join(', '));
  return lines.join('\n');
};
export const label = (name) => name.padEnd(16);

/** The .inc src/player.asm is assembled with: the tune's constants and tables. */
export function emit(c, source) {
  const field = (name) => c.insts.map((i) => i[name]);
  return [
    `; ${c.credit.title}, by ${c.credit.author}. Copyright (C) ${c.credit.released}.`,
    `; Made by tools/tune.mjs from ${source}: change that, not this.`,
    `${label('SPEED')}= ${c.speed}`,
    `${label('VOLUME')}= $${c.volume.toString(16).padStart(2, '0')}`,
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
    `${label('f_lo')}.byte ${TABLE.map((f) => '$' + (f & 255).toString(16).padStart(2, '0')).join(', ')}`,
    `${label('f_hi')}.byte ${TABLE.map((f) => '$' + (f >> 8).toString(16).padStart(2, '0')).join(', ')}`,
    '',
  ].join('\n');
}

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
    if (this.tick === 0) {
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
    if (--this.tick === 0) {
      for (let x = VOICES - 1; x >= 0; x--) {
        if (this.left[x] !== 1) continue;
        this.readEvent(x);
        if (this.pnote[x] === REST) continue;
        this.gate[x] = 0xfe; // hard restart: the gate off and the envelope quick, the frame before a note
        sid[7 * x + 5] = 0;
        sid[7 * x + 6] = 0;
      }
    }
    for (let x = VOICES - 1; x >= 0; x--) {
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

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/.*\//, ''))) {
  const [source, out] = process.argv.slice(2);
  const compiled = compile(parseTune(readFileSync(source, 'utf8')));
  writeFileSync(out, emit(compiled, source));
  const size = compiled.orders.length + compiled.patterns.reduce((n, p) => n + p.length + 2, 0) + compiled.insts.length * 6 + compiled.wctrl.length * 2;
  const seconds = ((compiled.steps.before + compiled.steps.after) * compiled.speed) / 50;
  console.log(`${out}: ${size} bytes of tune, ${seconds.toFixed(1)} s before it goes round (${compiled.steps.after * compiled.speed / 50} s of it again and again)`);
}
