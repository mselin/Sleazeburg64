// SPDX-License-Identifier: GPL-2.0-or-later
// The car radio's tunes, for the small player that plays them in play, while the player is in a car
// (src/radio-player.asm): one tune in src/radio.asm, and on Sleazeburg128 stations of several.
//
//   node tools/radio.mjs music/neon-mile.txt build/radio-tune.inc
//   node tools/radio.mjs --c128 music/stations.txt build/radio128-bank1.inc build/radio128-dial.inc
//
// A tune is a tune file as tools/tune.mjs reads it, with less in it, as the radio plays in the time a frame has left
// and in two small rooms (src/main.asm):
//
//   - no filter and no volume (the game's is 15), and a speed of 3 or more;
//   - an instrument's wave of one or two entries, the first for a note's first frame, the second from then on, with
//     no '|', no sweep and no pulse width of its own (every voice's is $0800, the siren's).
//
// Two things it can do that the title page's cannot. Each voice goes round on its own, so their lists may be of
// different lengths, each going into the longest a whole number of times. And an instrument may slide: a signed
// number added to the top byte of its frequency every frame from the note's third (for a drum that falls, say).
//
//   instrument kick ad=$08 sr=$00 wave=81:=c-6 11:=c-3 slide=-3
//
// The parts come in this order: main; the tune in bytes (compileRadio) and as an .inc for 64tass (emitRadio); when
// the radio may play, and what it shares with the game's sounds; and Radio, a model of the player. Then the same
// again for Sleazeburg128: its stations (parseStations), its two .incs, and its models, Dial, Bank1 and the two
// together, Radio128. The tests hold the 6502 to the models: tests/e2e/radio.test.mjs, radio-game.test.mjs and
// radio128.test.mjs; tools/radio.test.mjs holds the models to what is worked out by hand.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { FONT } from './font.mjs';
import {
  REST, TABLE, VOICES, bytes, duration, frequency, hexByte, label, octaveTables, parseTune, sequence,
} from './tune.mjs';

function main(args) {
  if (args[0] === '--c128') return main128(args.slice(1));
  const [source, out] = args;
  const compiled = compileRadio(parseTune(readFileSync(source, 'utf8')));
  writeFileSync(out, emitRadio(compiled, source));
  console.log(`${out}: ${compiled.size} of ${256 - VARS} bytes, ${duration(compiled)}`);
}

function main128([source, bank1, dial]) {
  const tuneFile = (name) => readFileSync(join(dirname(source), name), 'utf8');
  const stations = parseStations(readFileSync(source, 'utf8'), tuneFile);
  writeFileSync(bank1, emitBank1(stations, source));
  writeFileSync(dial, emitDial(stations, source));
  for (const { name, tunes } of stations)
    for (const { c, length } of tunes)
      console.log(`${name}: ${c.credit.title}, ${c.size} bytes, ${(length / 50).toFixed(1)} s`);
}

// ---------- the tune in the radio's bytes ----------

export const PW = 0x800; // every voice's pulse width, the siren's too (src/police.asm), which radio.init sets

/**
 * The tune in the radio's bytes: orders and patterns as tools/tune.mjs's compile (but a pattern is found by
 * where it starts among them all, p_start), and an instrument's ad, sr, its two wave entries
 * (control register and note: $00-$7f added to the note played, seven bits, $80 + n note n) and its slide.
 */
export function compileRadio(tune, { page = true } = {}) {
  if (tune.filter) throw new Error('the car radio has no filter');
  if (tune.volume !== 15) throw new Error('the car radio plays at the game\'s volume');
  if (tune.speed < 3) throw new Error('the car radio\'s speed must be 3 or more');
  const insts = [...tune.instruments.values()].map((ins) => {
    if (ins.sweep) throw new Error(`instrument ${ins.name}: the car radio has no sweep`);
    if (ins.pw !== PW) throw new Error(`instrument ${ins.name}: the car radio's pulse width is the siren's, $800`);
    if (ins.loop !== null || ins.wave.length > 2)
      throw new Error(`instrument ${ins.name}: the car radio's waves are one or two entries`);
    const [w1, w2 = w1] = ins.wave;
    const note = (w) => (w.absolute ? 0x80 | w.note : w.note & 0x7f); // (an absolute one is at most TOP_NOTE)
    return { ad: ins.ad, sr: ins.sr, c1: w1.ctrl, n1: note(w1), c2: w2.ctrl, n2: note(w2), slide: ins.slide & 0xff };
  });
  const { ostart, orders, patterns, steps } = sequence(tune, { ownRounds: true });
  const pStart = [];
  let at = 0;
  for (const p of patterns) {
    pStart.push(at);
    at += p.length;
  }
  if (at > 256) throw new Error('the car radio\'s patterns are longer than 256 bytes');
  const c = {
    speed: tune.speed, ostart, orders, pStart, patterns, insts, steps,
    credit: { title: tune.title, author: tune.author, released: tune.released },
  };
  c.size = VOICES + orders.length + pStart.length + at + insts.length * FIELDS.length + 2 * TABLE.length;
  // (Sleazeburg 64's in a page of its own; Sleazeburg128's in RAM bank 1, where a pattern's place in them all
  // and a voice's in its list are still a byte: sequence and the check above)
  if (page && c.size + VARS > 256)
    throw new Error(`the car radio's tune is ${c.size} bytes: with its player's ${VARS} more than its page`);
  return c;
}

// src/radio.asm's variables, in the tune's page after it, each a byte or one for each voice. They start as
// they are in the file: as the model's after it is made (Radio's constructor).
export const VAR_LIST = [
  ['tick', 1], ['shift', 1], ['opos', 3], ['pos', 3], ['trans', 3], ['inst', 3], ['dur', 3], ['left', 3],
  ['pnote', 3], ['ins', 3], ['age', 3], ['gate', 3], ['s_flo', 3], ['s_fhi', 3], ['s_ctrl', 3], ['s_ad', 3], ['s_sr', 3],
];
export const VARS = VAR_LIST.reduce((n, [, size]) => n + size, 0);

// ---------- the .inc ----------

/** The .inc src/radio.asm is assembled with: the tune's constant and tables, and the player's variables. */
export function emitRadio(c, source) {
  return [
    `; ${credit(c)}`,
    `; Made by tools/radio.mjs from ${source}: change that, not this.`,
    ...tuneTables(c),
    ...playerTables(),
    '; The player\'s variables, as they start.',
    ...variables(c).map(({ name, value }) => `${label(name)}.byte ${value.join(', ')}`),
    '',
  ].join('\n');
}

/** A tune's constants and tables, as the player reads them (src/radio-player.asm), in its own scope. */
function tuneTables(c) {
  return [
    `${label('SPEED')}= ${c.speed}`,
    `${label('INSTS')}= ${c.insts.length}`,
    `${label('orders')}`,
    bytes(c.orders),
    `${label('p_start')}.byte ${c.pStart.join(', ')}`,
    `${label('patterns')}`,
    ...c.patterns.map((p) => bytes(p)),
    ...FIELDS.flatMap((name) => {
      const values = c.insts.map((i) => (PLUS1.has(name) ? plus1(i[name]) : i[name]));
      return [`${label('i_' + name)}`, bytes(values)];
    }),
  ];
}

// An instrument's tables, in the order they are in. c2 is after c1 and n2 after n1, as the player reads an
// instrument's second entry INSTS on from its first.
const FIELDS = ['ad', 'sr', 'slide', 'c1', 'c2', 'n1', 'n2'];
// A wave entry's note as the player reads it: one more, so that it needs no 1 of its own to put b-6 at the
// start of the table (tools/tune.mjs's frequency), still seven bits.
const PLUS1 = new Set(['n1', 'n2']);
const plus1 = (n) => (n & 0x80) | ((n + 1) & 0x7f);

/** What every tune's player reads the same: each voice's registers and the frequencies of the top octave. */
const playerTables = () => [
  `${label('voff')}.byte 0, 7, 14 ; each voice's registers (src/radio.asm's put)`,
  ...octaveTables(),
];

/** The player's variables as they start (as the model's are when it is made), each a byte or one a voice. */
function variables(c) {
  const start = new Radio(c);
  return VAR_LIST.map(([name, size]) => {
    const value = [start[name]].flat();
    if (value.length !== size) throw new Error(`the model has no ${name} of ${size}`);
    return { name, value };
  });
}

const credit = (c) => `${c.credit.title}, by ${c.credit.author}. Copyright (C) ${c.credit.released}.`;

// ---------- when it may play ----------
// The player holds the tune when the main loop ends this many lines before the bottom interrupt, or nearer (lines
// 225-249, in the panel), where a frame of it might run into that interrupt and start the next pass late. A frame
// of it takes at most MOST cycles from the main loop's jmp to it (tests/e2e/radio.test.mjs holds it to that),
// READ of them before it reads the line. Read at the end of line BOTTOM - SKIP - 1, the last it plays from, the
// rest have the lines from there to the bottom interrupt less what the panel's bad lines take (spare): 1,446
// cycles from line 224, 1,383 from 225, for 1,387. SKIP is the fewest that leave them room (tools/radio.test.mjs).
// Flat out, a pass that colours the city mostly ends in those lines all the same (#198, docs/NOTES.md).
export const SKIP = 25;
export const BOTTOM = 250; // (the bottom interrupt's line: src/irq.asm)
export const MOST = 1400;
export const READ = 13; // (jmp 3, lda VIC_CTRL1 4, bmi 2, and lda VIC_RASTER reads on its fourth)
const PANEL_BAD = [223, 231, 239, 247]; // (the panel's rows, fine scroll 7: src/irq.asm)
/** The cycles from the end of line `line`, after the panel's interrupt (222 on), to the bottom interrupt. */
export const spare = (line) => (BOTTOM - 1 - line) * 63 - 43 * PANEL_BAD.filter((bad) => bad > line).length;

// ---------- what it shares with the game's sounds ----------
// The game's sounds come first: the siren has voice 1, the helicopter's chop voice 2 and Big Honk's honk voice 3.
// What a sound that has a voice needs of it, the radio puts back while the sound is heard (the sound writes the rest;
// the pulse width, the siren's, the radio never changes): the siren (src/police.asm's init), the chop (src/foot.asm's
// init; not its sustain and release, which src/heli.asm sets as it comes) and the honk (src/honk.asm's init).
export const RESTORE = [
  { 5: 0, 6: 0xf0 },
  { 7: 0, 8: 7, 12: 7 },
  { 14: 0, 19: 0x04, 20: 0 },
];

/** The SID's 25 registers as the game starts: every voice's pulse width the siren's (radio.init). */
export function newSid() {
  const sid = new Array(25).fill(0);
  for (let x = 0; x < VOICES; x++) {
    sid[7 * x + 2] = PW & 0xff;
    sid[7 * x + 3] = PW >> 8;
  }
  return sid;
}

// ---------- the model of the player ----------

/**
 * The radio, as src/radio.asm plays it, a frame at a time: sid holds what it has written to the SID's 25
 * registers. Its variables have the same names as the player's; s_* are what it means a voice to play.
 */
export class Radio {
  constructor(c, sid = newSid()) {
    this.c = c;
    this.all = c.patterns.flat();
    this.sid = sid;
    this.shift = 0;
    this.tick = 0;
    const v3 = (x) => new Array(VOICES).fill(x);
    Object.assign(this, {
      opos: [...c.ostart], pos: v3(0), trans: v3(0), inst: v3(0), dur: v3(0), left: v3(1),
      pnote: v3(0), ins: v3(0), age: v3(2), gate: v3(0xfe),
      s_flo: v3(0), s_fhi: v3(0), s_ctrl: v3(0), s_ad: v3(0), s_sr: v3(0),
    });
    for (let x = 0; x < VOICES; x++) {
      this.nextPattern(x);
      this.readEvent(x);
    }
  }

  nextPattern(x) {
    const { orders, pStart } = this.c;
    for (;;) {
      const b = orders[this.opos[x]++];
      if (b === 0xff) this.opos[x] = orders[this.opos[x]];
      else if (b >= 0x80) this.trans[x] = (b + 0x60) & 0xff;
      else {
        this.pos[x] = pStart[b];
        return;
      }
    }
  }

  readEvent(x) {
    for (;;) {
      const b = this.all[this.pos[x]];
      this.pos[x] = (this.pos[x] + 1) & 0xff;
      if (b === 0xff) this.nextPattern(x);
      else if (b >= 0xc0) this.inst[x] = b & 0x1f;
      else if (b >= 0x80) this.dur[x] = (b & 0x3f) + 1;
      else {
        this.pnote[x] = b === REST ? REST : (b + this.trans[x]) & 0xff;
        return;
      }
    }
  }

  /**
   * One pass of the game's main loop: raster, the line it has got to (0-311); foot, the player on foot; busy,
   * which voices an effect has. Returns whether the radio played.
   */
  frame({ raster = 0, foot = false, busy = [false, false, false] } = {}) {
    if (raster >= BOTTOM - SKIP && raster < BOTTOM) return false; // the tune holds
    const { c, sid } = this;
    if (foot) this.gate.fill(0xfe);
    else this.sequence(c);
    for (let x = 0; x < VOICES; x++) {
      if (busy[x]) {
        this.gate[x] = 0xfe; // (quiet until its next note)
        for (const [r, v] of Object.entries(RESTORE[x])) sid[r] = v;
        continue;
      }
      const v = 7 * x;
      sid[v] = this.s_flo[x];
      sid[v + 1] = this.s_fhi[x];
      sid[v + 5] = this.s_ad[x];
      sid[v + 6] = this.s_sr[x];
      sid[v + 4] = this.s_ctrl[x] & this.gate[x];
    }
    return true;
  }

  /** The tune's part of a frame: what each voice is to play, in s_*. */
  sequence(c) {
    if (this.tick === 0) { // a step's first frame: the notes read ahead start
      for (let x = VOICES - 1; x >= 0; x--) {
        if (--this.left[x]) continue;
        this.left[x] = this.dur[x];
        if (this.pnote[x] === REST) {
          this.gate[x] = 0xfe;
          continue;
        }
        const i = c.insts[(this.ins[x] = this.inst[x])];
        this.age[x] = 0;
        this.s_ad[x] = i.ad;
        this.s_sr[x] = i.sr;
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
        this.s_ad[x] = 0;
        this.s_sr[x] = 0;
      }
    }
    for (let x = VOICES - 1; x >= 0; x--) { // every frame: the note's wave, by its age, then its slide
      const i = c.insts[this.ins[x]];
      if (this.age[x] >= 2) {
        this.s_fhi[x] = (this.s_fhi[x] + i.slide) & 0xff;
        continue;
      }
      const [ctrl, n] = this.age[x] ? [i.c2, i.n2] : [i.c1, i.n1];
      this.age[x]++;
      this.s_ctrl[x] = ctrl;
      // The note being played is still pnote: what is read ahead comes in a step's last frame, the third or later.
      const f = frequency(n & 0x80 ? n & 0x7f : (n + this.pnote[x]) & 0x7f);
      this.s_flo[x] = f & 0xff;
      this.s_fhi[x] = f >> 8;
    }
  }
}

// ---------- Sleazeburg128's radio: stations of several tunes ----------
// A list of stations, in the order R goes round them, each with its tunes, in the order N goes through them
// and they follow each other (tune files as above, next to the list):
//
//   station sid fm
//   tune    neon-mile.txt
//
// Out: the tunes, each with its own copy of the player (src/radio-player.asm, which addresses a tune's tables
// and variables absolutely), for src/bank1.asm in RAM bank 1; and the names and titles the panel shows, for its dial.

/** The stations of a list (text), each tune compiled from the file read(name) gives. */
export function parseStations(text, read) {
  const stations = [];
  for (const [n, raw] of text.split('\n').entries()) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [word, ...rest] = line.split(/\s+/);
    const value = rest.join(' ');
    const where = `stations line ${n + 1}`;
    if (word === 'station') {
      if (!value) throw new Error(`${where}: a station needs a name`);
      stations.push({ name: value.toUpperCase(), tunes: [] });
    } else if (word === 'tune') {
      if (!stations.length) throw new Error(`${where}: a tune before any station`);
      let c;
      try {
        c = compileRadio(parseTune(read(value)), { page: false });
      } catch (e) {
        throw new Error(`${where}: ${value}: ${e.message}`);
      }
      stations.at(-1).tunes.push({ file: value, c, length: tuneLength(c) });
    } else throw new Error(`${where}: what is '${word}'?`);
  }
  if (!stations.length) throw new Error('no stations');
  for (const st of stations) if (!st.tunes.length) throw new Error(`station ${st.name}: no tunes`);
  const tunes = stations.flatMap((st) => st.tunes);
  if (tunes.length > 255) throw new Error('more than 255 tunes'); // ($ff: none, src/bank1.asm's current)
  for (const st of stations) for (const t of st.tunes) checkShown(st.name, panelText(st, t));
  return stations;
}

/** Refuses a text the panel cannot show. */
function checkShown(station, shown) {
  if (shown.length > PANEL) throw new Error(`station ${station}: '${shown}' is longer than the panel's ${PANEL}`);
  for (const ch of shown)
    if (ch !== ' ' && !(ch in FONT)) throw new Error(`station ${station}: '${shown}': the font has no '${ch}'`);
}

const PANEL = 40; // the panel's row
/** What the panel's row 3 says while a tune plays (src/bank1.asm's dial.row, which src/dial.asm's idle asks for). */
const panelText = (station, tune) => `RADIO ${station.name}: ${tune.c.credit.title.toUpperCase()}`;

export const MINUTE = 3000; // frames: a tune plays a whole number of its rounds, and at least this long
/** In frames: the tune's rounds, before and after its '|', the fewest that are a minute or more. */
export function tuneLength(c) {
  const { before, after } = c.steps;
  let steps = before + after;
  while (steps * c.speed < MINUTE) steps += after;
  if (steps * c.speed > 0xffff) throw new Error(`${c.credit.title} is longer than src/bank1.asm counts`);
  return steps * c.speed;
}

// ---------- Sleazeburg128's .incs ----------

/** The .inc src/bank1.asm is assembled with: every tune with its own player, and tables of them all. */
export function emitBank1(stations, source) {
  const tunes = stations.flatMap((st) => st.tunes);
  const text = (s) => {
    if (!/^[\x20-\x7e]*$/.test(s)) throw new Error(`'${s}': only printable ASCII in a credit`);
    return `.text "${s.replaceAll('"', '""')}"`;
  };
  const lines = [
    "; Sleazeburg128's radio: its tunes, in RAM bank 1. " +
      `Made by tools/radio.mjs from ${source}: change that, not this.`,
    `${label('TUNES')}= ${tunes.length}`,
    `${label('VARS')}= ${VARS}                  ; the bytes of a tune's player's variables, from tick`,
    ...playerTables(),
    ...noteTables(),
  ];
  tunes.forEach((t, i) => {
    const vars = variables(t.c);
    lines.push(
      '',
      `tune${i}           .block                  ; ${t.file}: ${(t.length / 50).toFixed(1)} s`,
      `; ${credit(t.c)}`,
      '                .include "radio-player.asm"',
      ...tuneTables(t.c),
      '; The player\'s variables, and as they start (its reset).',
      ...vars.map(({ name, value }) => `${label(name)}.byte ${value.join(', ')}`),
      `${label('start')}.byte ${vars.flatMap(({ value }) => value).join(', ')}`,
      `${label('credit')}${text(credit(t.c))}`,
      '                .bend',
    );
  });
  const table = (name, f) => `${label(name)}.byte ${tunes.map(f).join(', ')}`;
  lines.push(
    '',
    '; Each tune\'s player and reset, and how many frames it plays (tools/radio.mjs tuneLength).',
    table('plays_lo', (t, i) => `<tune${i}.play`),
    table('plays_hi', (t, i) => `>tune${i}.play`),
    table('resets_lo', (t, i) => `<tune${i}.reset`),
    table('resets_hi', (t, i) => `>tune${i}.reset`),
    table('lengths_lo', (t) => hexByte(t.length & 0xff)),
    table('lengths_hi', (t) => hexByte(t.length >> 8)),
    '',
  );
  return lines.join('\n');
}

/**
 * Sleazeburg128's: the frequency of every note the player works out (seven bits: tools/tune.mjs's note and the 1
 * radio.mjs adds), so that its player in bank 1 reads it in one go instead of halving the top octave's (#175: the
 * time it takes at the start of a note).
 */
export const NOTE_FREQS = Array.from({ length: 128 }, (_, a) => frequency((a + 127) & 0x7f));
const noteTables = () => [
  `${label('n_lo')}.byte ${NOTE_FREQS.map((f) => hexByte(f & 255)).join(', ')}`,
  `${label('n_hi')}.byte ${NOTE_FREQS.map((f) => hexByte(f >> 8)).join(', ')}`,
];

/** The .inc src/bank1.asm's dial is assembled with: the stations, their tunes and what the panel says of them. */
export function emitDial(stations, source) {
  const tunes = stations.flatMap((st) => st.tunes);
  const first = [];
  let n = 0;
  for (const st of stations) {
    first.push(n);
    n += st.tunes.length;
  }
  const texts = [], comments = [], nameAt = [], titleAt = [];
  const add = (s, at) => {
    at.push(texts.length);
    texts.push(...[...s].map(screenCode), 0xff);
    comments.push(`${texts.length - s.length - 1}: ${s}`);
  };
  for (const st of stations) add(`RADIO ${st.name}: `, nameAt);
  for (const t of tunes) add(t.c.credit.title.toUpperCase(), titleAt);
  if (texts.length > 256) throw new Error(`the panel's texts are ${texts.length} bytes, more than a page`);
  return [
    `; Sleazeburg128's radio: its stations and what the panel says. Made by tools/radio.mjs from ${source}: change`,
    '; that, not this.',
    `${label('STATIONS')}= ${stations.length}`,
    `${label('first')}.byte ${[...first, tunes.length].join(', ')} ; each station's first tune, and TUNES`,
    `${label('now')}.byte ${first.join(', ')} ; each station's tune, as it starts: its first`,
    `${label('name_at')}.byte ${nameAt.join(', ')} ; where each station's line starts in texts`,
    `${label('title_at')}.byte ${titleAt.join(', ')} ; and each tune's title`,
    `${label('texts')}; in screen codes, each ending in $ff`,
    ...comments.map((c) => `; ${c}`),
    bytes(texts),
    '',
  ].join('\n');
}

// The text as the screen shows it: the font's characters where the C64's screen codes have them.
const screenCode = (ch) => (ch >= 'A' && ch <= 'Z' ? ch.charCodeAt(0) - 64 : ch.charCodeAt(0));

// ---------- the models of Sleazeburg128's radio ----------

export const KEY = { R: 0x02, M: 0x10, N: 0x80 }; // the keys' bits as src/dial.asm reads them (port B)
export const PAUSED = 1; // and src/bank1.asm's flags: the tune held, and a voice for each sound that has one
export const BUSY = [2, 4, 8];

/** The whole radio, a bottom interrupt at a time: the keys pressed since the last, on foot, the sounds. */
export class Radio128 {
  constructor(stations, sid = newSid()) {
    this.dial = new Dial(stations);
    this.bank1 = new Bank1(stations.flatMap((st) => st.tunes), sid);
    this.sid = sid;
  }

  frame({ keys = 0, foot = false, busy = [false, false, false] } = {}) {
    this.dial.press(keys);
    if (this.bank1.frame(this.dial.tune, this.dial.flags({ foot, busy }))) this.dial.next();
  }
}

/**
 * src/bank1.asm, the radio in RAM bank 1, once a frame from the bottom interrupt (src/dial.asm's irq): the tune
 * wanted and the flags (PAUSED, BUSY). Another tune than last time starts from its beginning, with a frame held
 * first (the gates off and the envelopes quick: a hard restart). A tune not held counts down its length, and
 * says when it has ended, after which even the same tune starts again.
 */
export class Bank1 {
  constructor(tunes, sid = newSid()) {
    this.tunes = tunes; // ({c, length}, in order)
    this.sid = sid;
    this.flags = 0; // (src/bank1.asm's variables: the flags of the last frame, PAUSED in too if it restarted)
    this.current = 0xff;
    this.playing = 0;
    this.count = 0;
    this.ended = 0;
    this.player = null;
  }

  frame(tune, flags) {
    if (tune !== this.current) {
      this.current = this.playing = tune;
      this.player = new Radio(this.tunes[tune].c, this.sid);
      this.count = this.tunes[tune].length;
      flags |= PAUSED;
    }
    this.flags = flags;
    this.ended = 0;
    if (!(flags & PAUSED)) {
      this.count = (this.count - 1) & 0xffff;
      if (this.count === 0) {
        this.ended = 1;
        this.current = 0xff;
      }
    }
    this.player.frame({ foot: !!(flags & PAUSED), busy: BUSY.map((b) => !!(flags & b)) });
    return this.ended;
  }
}

/**
 * src/bank1.asm's dial: the station, each station's tune, the music on or off. The keys pressed (KEY) are
 * dealt with in the bottom interrupt, M then R then N; then the flags, and a tune that has ended goes on to
 * the station's next (round to its first).
 */
export class Dial {
  constructor(stations) {
    this.stations = stations;
    this.first = [];
    let n = 0;
    for (const st of stations) {
      this.first.push(n);
      n += st.tunes.length;
    }
    this.first.push(n);
    this.now = this.first.slice(0, -1);
    this.station = 0;
    this.tune = 0;
    this.off = 0;
  }

  press(keys) {
    if (keys & KEY.M) this.off ^= 1;
    if (keys & KEY.R) {
      this.station = (this.station + 1) % this.stations.length;
      this.tune = this.now[this.station];
    }
    if (keys & KEY.N) this.next();
  }

  next() {
    const s = this.station;
    let t = this.now[s] + 1;
    if (t >= this.first[s + 1]) t = this.first[s];
    this.now[s] = this.tune = t;
  }

  flags({ foot = false, busy = [false, false, false] } = {}) {
    return (foot || this.off ? PAUSED : 0) | BUSY.reduce((f, b, x) => f | (busy[x] ? b : 0), 0);
  }

  /** Row 3 of the panel with no message, or null for the election fund's. */
  panel(foot = false) {
    if (foot || this.off) return null;
    const st = this.stations[this.station];
    return panelText(st, st.tunes[this.tune - this.first[this.station]]);
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/.*\//, ''))) main(process.argv.slice(2));
