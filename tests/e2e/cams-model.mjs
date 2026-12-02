// SPDX-License-Identifier: GPL-2.0-or-later
// A model of Sleazeburg128's GAGGLE cameras (src/cams.asm, in bank 1, and its bytes in bank 0: src/status.asm's
// boost and said128, src/dial.asm's done), worked out again here so that the tests hold the program to it frame by
// frame.
//
// How they look: on modern, a clock a frame on each bottom interrupt, round every 100, the light lit for the first
// 34 of them, or flashing for 50 frames after a report (lit in frames 7-12 and 19-24 of each 25 of the clock); on
// classic, the pavement. Each frame bank 1 draws each kind's look into its character, 118 (kind A) or 119 (kind B),
// at CAMS_GLYPHS in bank 0, when it is not the one already drawn: the look is an offset into build/cams128.bin
// (tools/cams.mjs's CAM_LOOKS, 16 bytes each, kind A's 8 then kind B's).
//
// What they see, on modern, after each pass (watch, in the fresh frame's bottom interrupt, after emergency
// braking's look and before the driver assistance's count): the camera whose table (build/cams128-sight.bin) has
// the player's cell, for status.asm's boost (a crime it sees half again, and the next police car at once);
// watching, reckless driving, and the report of what boost saw: the camera's kind flashing, and a line.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './vice.mjs';
import { assets128 } from './game.mjs';

export const CAMS = {
  PERIOD: 100, LIT_FOR: 34, BEAT: 25, NONE: 0, UNLIT: 16, LIT: 32, NOT_YET: 0xff, NONE_SEES: 0xff,
  N: 17, CELLS: 24, SIDE: 192, TABLE: 72, KIND_B: 8, PAVEMENT: 4,
  SPEEDING: 640, ON_PAVEMENT: 307, RECKLESS: 2 * 2, AGAIN: 4 * 50, FLASH: 50, SAY_GAP: 6 * 50, LINES: 6,
  MSG_CAM: 12, COOL: 9 * 50, SAID: 0x40,
};

// Bank 1's lists: where each camera stands and where its table starts (16 bits, lo then hi), then the tables.
const SIGHT = readFileSync(join(ROOT, 'build/cams128-sight.bin'));
const list = (k) => Array.from({ length: CAMS.N }, (_, i) => SIGHT[2 * k * CAMS.N + i] | (SIGHT[(2 * k + 1) * CAMS.N + i] << 8));
export const CAM_AT = list(0).map((x, i) => ({ x, y: list(1)[i], ox: list(2)[i], oy: list(3)[i] }));
const tableOf = (i) => SIGHT.subarray(8 * CAMS.N + i * CAMS.TABLE, 8 * CAMS.N + (i + 1) * CAMS.TABLE);
/** A camera's kind: 0 (A, character 118) or 1 (B, 119), by which half of its tile it stands in. */
export const camKindOf = (i) => (CAM_AT[i].x & CAMS.KIND_B ? 1 : 0);

/** Which camera sees (x, y), as watch looks it up: the last in the list whose table has the cell, else NONE_SEES. */
export function camSeeing(x, y) {
  for (let i = CAMS.N - 1; i >= 0; i--) {
    const dx = (x - CAM_AT[i].ox) & 0xffff, dy = (y - CAM_AT[i].oy) & 0xffff;
    if (dx >= CAMS.SIDE || dy >= CAMS.SIDE) continue;
    if (tableOf(i)[(dy >> 3) * 3 + (dx >> 6)] & (0x80 >> ((dx >> 3) & 7))) return i;
  }
  return CAMS.NONE_SEES;
}

/**
 * The cameras in a game of Sleazeburg128: `F` the labels of the whole program (src/c128.asm), `modern` whether the
 * game is on modern. Where the clock stood when the game began is not modelled (it ran on the title page, which
 * the models do not follow): the first pass() takes it from the program (synced), and the model goes on from there.
 * `traffic` (World's) is what boost hurries.
 */
export class Cams {
  constructor({ F, modern }) {
    Object.assign(this, { F, modern, synced: false, traffic: null });
    // Bank 1's: each kind's look drawn, the clock, each kind's frames flashing, the frames before another line,
    // the line next, what CAM_SEES was last told, each camera's frames before it reports reckless driving again.
    Object.assign(this, { shown: [CAMS.NOT_YET, CAMS.NOT_YET], clock: 0, flashing: [0, 0], lineWait: 0, line: 0, told: 0xff });
    this.sawWait = new Array(CAMS.N).fill(0);
    // Bank 0's (status.asm): CAM_SEES, CAM_SAW, CAM_CRIME, cam_flat, cam_least.
    Object.assign(this, { sees: 0xff, saw: 0xff, crime: 0, flat: 0, least: 0 });
  }
  /** cams.frame: one bottom interrupt's. */
  frame() {
    if (!this.modern) {
      if (this.told !== 0xff) this.sees = this.told = 0xff;
      this.shown = [CAMS.NONE, CAMS.NONE];
      return;
    }
    this.clock = this.clock + 1 >= CAMS.PERIOD ? 0 : this.clock + 1;
    this.sawWait = this.sawWait.map((n) => (n ? n - 1 : 0));
    if (this.lineWait) this.lineWait--;
    for (const k of [1, 0]) {
      let look = this.clock < CAMS.LIT_FOR ? CAMS.LIT : CAMS.UNLIT;
      if (this.flashing[k]) {
        this.flashing[k]--;
        const m = this.clock % CAMS.BEAT;
        look = m >= 19 || (m >= 7 && m <= 12) ? CAMS.LIT : CAMS.UNLIT;
      }
      this.shown[k] = look;
    }
  }
  /**
   * cams.watch, after a pass of World `w` on modern, `a` its driver assistance (assist-model.mjs) or null: who
   * sees the player; watching (the heat's time to cool afresh, unless its low byte is 0); reckless driving
   * (|car.fwd| over SPEEDING, or ON_PAVEMENT on the pavement, in a car, where a camera sees it, once in AGAIN
   * frames a camera: CAM_CRIME, once bank 0 has added the last); and a report of what boost saw (CAM_SAW): its
   * kind flashing, and a line if none for SAY_GAP frames, nothing has been said since, and nothing else to say.
   */
  watch(w, a) {
    const [x, y] = w.playerAt ?? w.at, now = camSeeing(x, y), heat = w.heat, car = w.car;
    if (now !== 0xff && heat.level && heat.cool & 255) heat.cool = CAMS.COOL;
    let caught = false;
    if (now !== 0xff && !w.player.on && !this.sawWait[now] && car.fast !== 0x80) {
      const limit = (car.ground === CAMS.PAVEMENT ? CAMS.ON_PAVEMENT : CAMS.SPEEDING) + 1;
      const fwd = (car.fast << 8) | car.speedLo, v = car.fast & 0x80 ? (0x10000 - fwd) & 0xffff : fwd;
      caught = v >= limit;
    }
    this.sees = this.told = now;
    const saw = this.saw;
    this.saw = 0xff;
    if (caught) {
      if (this.crime) caught = false;
      else this.crime = CAMS.RECKLESS;
    }
    if (caught) this.sawWait[now] = CAMS.AGAIN;
    if (saw !== 0xff) {
      this.flashing[camKindOf(saw & 0x1f)] = CAMS.FLASH;
      if (!this.lineWait) {
        this.lineWait = CAMS.SAY_GAP;
        if (!(saw & CAMS.SAID) && a && !a.msg) a.msg = CAMS.MSG_CAM + this.line;
      }
    }
    this.line = (this.line + 1) % CAMS.LINES;
  }
  /**
   * status.asm's boost, at the start of every heat_a: `halves` of a crime the camera that sees the player sees
   * count half again (rounded up), leave the camera in CAM_SAW, and call the next police car at once (the browser's
   * hurry); not a top-up to a level (`flat`: police.asm's add_flat). At least `least` either way (jack128's).
   */
  boost(halves, flat) {
    if (!flat) {
      if (this.sees !== 0xff) {
        this.saw = this.sees;
        halves = (halves + (halves >> 1) + (halves & 1)) & 255;
        if (this.traffic) this.traffic.chaseWait = 0;
      }
      if (halves < this.least) halves = this.least;
    }
    this.least = 0;
    return halves;
  }
  /** status.asm's said128: something said over what boost left for bank 1 to say. */
  said() {
    if (this.saw !== 0xff) this.saw |= CAMS.SAID;
  }
  /** dial.asm's done, at the end of each pass: bank 1's crime added, if any. */
  done(heat) {
    if (!this.crime) return;
    const halves = this.crime;
    this.crime = 0;
    heat.add(halves);
  }
  /** Characters 118 and 119 as they are now: each kind's as drawn, or the city's own (the pavement) before the first. */
  get glyphs() {
    const at = (k) => (this.shown[k] === CAMS.NOT_YET ? CAMS.NONE : this.shown[k]) + k * 8;
    return [...assets128.looks.subarray(at(0), at(0) + 8), ...assets128.looks.subarray(at(1), at(1) + 8)];
  }
  /** Sleazeburg128's city with the cameras as they are now, for the picture (game.mjs's expectedPicture). */
  city() {
    const chars = Uint8Array.from(assets128.chars);
    chars.set(this.glyphs, 118 * 8);
    return { ...assets128, chars };
  }
  /** Take the program's cameras, as the game began. */
  async sync(vice, L) {
    const { glyphs, ...state } = await readCams(vice, L, this.F);
    Object.assign(this, state, { synced: true });
  }
  get state() {
    const { shown, clock, flashing, lineWait, line, told, sawWait, sees, saw, crime, flat, least } = this;
    return { shown: [...shown], clock, flashing: [...flashing], lineWait, line, told, sawWait: [...sawWait], sees, saw, crime, flat, least, glyphs: this.glyphs };
  }
}

/** The cameras in the program: bank 1's bytes, bank 0's, and characters 118 and 119 (L the game's labels). */
export async function readCams(vice, L, F) {
  const b = await vice.read(F['cams.shown'], 9 + CAMS.N, 'ram01'), z = await vice.read(L['status.CAM_SEES'], 5);
  return {
    shown: [b[0], b[1]], clock: b[2], flashing: [b[3], b[4]], lineWait: b[5] | (b[6] << 8), line: b[7], told: b[8],
    sawWait: [...b.subarray(9, 9 + CAMS.N)], sees: z[0], saw: z[1], crime: z[2], flat: z[3], least: z[4],
    glyphs: [...(await vice.read(L.CAMS_GLYPHS, 16))],
  };
}
