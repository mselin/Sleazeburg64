// SPDX-License-Identifier: GPL-2.0-or-later
// The car radio's tune, for the small player in src/radio.asm that plays it in play, while the player is in a car.
//
//   node tools/radio.mjs music/radio.txt build/radio-tune.inc
//
// A tune file as tools/tune.mjs reads it, with less in it, as the radio plays in the time a frame has left and
// in two small rooms (src/main.asm): no filter and no volume (the game's is 15), a speed of 3 or more, and an
// instrument's wave of one or two entries, the first for a note's first frame, the second from then on, with no
// '|', no sweep and no pulse width of its own (every voice's is $0800, the siren's). Each voice goes round on its
// own, so their lists may be of different lengths, each going into the longest a whole number of times. Instead an instrument may slide: a signed number added to the top byte of its frequency
// every frame from the note's third (for a drum that falls, say).
//
//   instrument kick ad=$08 sr=$00 wave=81:=c-6 11:=c-3 slide=-3
//
// Out: the tune as src/radio.asm reads it, an .inc for 64tass, all of it in one page. Radio is a model of the
// player that tools/radio.test.mjs and tests/e2e/radio.test.mjs check it against.
import { readFileSync, writeFileSync } from 'node:fs';
import { REST, TABLE, VOICES, bytes, frequency, label, parseTune, sequence } from './tune.mjs';

// The player holds the tune when the main loop ends this many lines before the bottom interrupt, or nearer: below
// the city's picture (lines 216-249). From line 215, the last it plays from, to the bottom interrupt are 35 lines,
// 2,205 cycles; less the split's interrupt (to line 216 and a little), the panel's (lines 221-223, about 150),
// and the bad lines at 215, 223, 231, 239 and 247 (about 43 each), about 1,750 are the player's. MOST is the most
// it takes in a frame (tests/e2e/radio.test.mjs holds it to that).
export const SKIP = 34;
export const BOTTOM = 250; // (the bottom interrupt's line: src/irq.asm)
export const MOST = 1400;
// src/radio.asm's variables, in the tune's page after it, each a byte or one for each voice. They start as
// they are in the file: as the model's after it is made (Radio's constructor).
export const VAR_LIST = [
  ['tick', 1], ['shift', 1], ['opos', 3], ['pos', 3], ['trans', 3], ['inst', 3], ['dur', 3], ['left', 3], ['pnote', 3],
  ['ins', 3], ['age', 3], ['gate', 3], ['s_flo', 3], ['s_fhi', 3], ['s_ctrl', 3], ['s_ad', 3], ['s_sr', 3],
];
export const VARS = VAR_LIST.reduce((n, [, size]) => n + size, 0);
export const PW = 0x800; // every voice's pulse width, the siren's too (src/police.asm), which radio.init sets
const FIELDS = ['ad', 'sr', 'slide', 'c1', 'c2', 'n1', 'n2']; // (c2 after c1, n2 after n1: the player reads
// an instrument's second entry INSTS on from its first)
// A wave entry's note as the player reads it: one more, so that it needs no 1 of its own to put b-6 at the
// start of the table (tools/tune.mjs's frequency), still seven bits.
const PLUS1 = new Set(['n1', 'n2']);
const plus1 = (n) => (n & 0x80) | ((n + 1) & 0x7f);

/**
 * The tune in the radio's bytes: orders and patterns as tools/tune.mjs's compile (but a pattern is found by
 * where it starts among them all, p_start), and an instrument's ad, sr, its two wave entries
 * (control register and note: $00-$7f added to the note played, seven bits, $80 + n note n) and its slide.
 */
export function compileRadio(tune) {
  if (tune.filter) throw new Error('the car radio has no filter');
  if (tune.volume !== 15) throw new Error('the car radio plays at the game\'s volume');
  if (tune.speed < 3) throw new Error('the car radio\'s speed must be 3 or more');
  const insts = [...tune.instruments.values()].map((ins) => {
    if (ins.sweep) throw new Error(`instrument ${ins.name}: the car radio has no sweep`);
    if (ins.pw !== PW) throw new Error(`instrument ${ins.name}: the car radio's pulse width is the siren's, $800`);
    if (ins.loop !== null || ins.wave.length > 2) throw new Error(`instrument ${ins.name}: the car radio's waves are one or two entries`);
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
  if (c.size + VARS > 256) throw new Error(`the car radio's tune is ${c.size} bytes: with its player's ${VARS} more than its page`);
  return c;
}

/** The .inc src/radio.asm is assembled with: the tune's constant and tables, and the player's variables. */
export function emitRadio(c, source) {
  const start = new Radio(c);
  return [
    `; ${c.credit.title}, by ${c.credit.author}. Copyright (C) ${c.credit.released}.`,
    `; Made by tools/radio.mjs from ${source}: change that, not this.`,
    `${label('SPEED')}= ${c.speed}`,
    `${label('INSTS')}= ${c.insts.length}`,
    `${label('orders')}`,
    bytes(c.orders),
    `${label('p_start')}.byte ${c.pStart.join(', ')}`,
    `${label('patterns')}`,
    ...c.patterns.map((p) => bytes(p)),
    ...FIELDS.flatMap((name) => [`${label('i_' + name)}`, bytes(c.insts.map((i) => (PLUS1.has(name) ? plus1(i[name]) : i[name])))]),
    `${label('voff')}.byte 0, 7, 14 ; each voice's registers (src/radio.asm's put)`,
    `${label('f_lo')}.byte ${TABLE.map((f) => '$' + (f & 255).toString(16).padStart(2, '0')).join(', ')}`,
    `${label('f_hi')}.byte ${TABLE.map((f) => '$' + (f >> 8).toString(16).padStart(2, '0')).join(', ')}`,
    '; The player\'s variables, as they start.',
    ...VAR_LIST.map(([name, size]) => {
      const value = [start[name]].flat();
      if (value.length !== size) throw new Error(`the model has no ${name} of ${size}`);
      return `${label(name)}.byte ${value.join(', ')}`;
    }),
    '',
  ].join('\n');
}

// What an effect that has a voice needs of it, which the radio puts back while the effect is heard (it writes
// the rest; the pulse width, the siren's, it never changes): the siren (src/police.asm's init), the helicopter's chop (src/foot.asm's init; not its sustain and
// release, which src/heli.asm sets as it comes) and Big Honk's honk (src/honk.asm's init).
export const RESTORE = [
  { 5: 0, 6: 0xf0 },
  { 7: 0, 8: 7, 12: 7 },
  { 14: 0, 19: 0x04, 20: 0 },
];

/**
 * The radio, as src/radio.asm plays it, a frame at a time: sid holds what it has written to the SID's 25
 * registers. Its variables have the same names as the player's; s_* are what it means a voice to play.
 */
export class Radio {
  constructor(c) {
    this.c = c;
    this.all = c.patterns.flat();
    this.sid = new Array(25).fill(0);
    this.shift = 0;
    for (let x = 0; x < VOICES; x++) {
      this.sid[7 * x + 2] = PW & 0xff;
      this.sid[7 * x + 3] = PW >> 8;
    }
    this.tick = 0;
    const v3 = (x) => new Array(VOICES).fill(x);
    Object.assign(this, {
      opos: [...c.ostart], pos: v3(0), trans: v3(0), inst: v3(0), dur: v3(0), left: v3(1), pnote: v3(0), ins: v3(0), age: v3(2), gate: v3(0xfe),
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

  sequence(c) {
    if (this.tick === 0) {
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
    if (--this.tick === 0) {
      for (let x = VOICES - 1; x >= 0; x--) {
        if (this.left[x] !== 1) continue;
        this.readEvent(x);
        if (this.pnote[x] === REST) continue;
        this.gate[x] = 0xfe; // hard restart: the gate off and the envelope quick, the frame before a note
        this.s_ad[x] = 0;
        this.s_sr[x] = 0;
      }
    }
    for (let x = VOICES - 1; x >= 0; x--) {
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

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/.*\//, ''))) {
  const [source, out] = process.argv.slice(2);
  const compiled = compileRadio(parseTune(readFileSync(source, 'utf8')));
  writeFileSync(out, emitRadio(compiled, source));
  const seconds = ((compiled.steps.before + compiled.steps.after) * compiled.speed) / 50;
  console.log(`${out}: ${compiled.size} of ${256 - VARS} bytes, ${seconds.toFixed(1)} s before it goes round (${compiled.steps.after * compiled.speed / 50} s of it again and again)`);
}
