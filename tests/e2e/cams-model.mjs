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
//
// Tampering, first (upkeep): a camera rammed by the player's car or shot by the player's bullet (spent) beeps for
// WAIL frames, high and low in turn (assist-model.mjs's warble, as loud as the player is near), is a crime for
// CAM_CRIME and says a line; then it is down for FIX frames, with a line, and back up once off screen. Alarmed or
// down it sees nothing, and its kind's character on screen is its own look. Those alarmed or down are a list, in
// the order tampered with (troubles), which the frame's countdowns and upkeep go through last first.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './vice.mjs';
import { VIEW_H, VIEW_W, assets128 } from './game.mjs';
import { SIN } from './car-model.mjs';
import { loudness, quarters } from './assist-model.mjs';

export const CAMS = {
  PERIOD: 100, LIT_FOR: 34, BEAT: 25, NONE: 0, UNLIT: 16, LIT: 32, DOWN: 48, NOT_YET: 0xff, NONE_SEES: 0xff,
  N: 17, CELLS: 24, SIDE: 192, TABLE: 72, KIND_B: 8, PAVEMENT: 4,
  SPEEDING: 640, ON_PAVEMENT: 307, RECKLESS: 2 * 2, AGAIN: 4 * 50, FLASH: 50, SAY_GAP: 6 * 50, LINES: 6,
  MSG_CAM: 12, MSG_TAMPER: 18, MSG_DOWN: 21, COOL: 9 * 50, SAID: 0x40,
  // tampering: |car.fwd| to ram one, the car's body (its middle less NEAR either way; along and across it in 1/256
  // pixel), a bullet within 6 of the point SHOT up from the foot (each row's least across and how many), the
  // crime, the alarm's frames, its beat, the frames down, and the window's margins (on screen, back up)
  KNOCK: 77, NEAR: 13, BODY_U: 2944, BODY_V: 1792, SHOT: 5, BASE: [2, 1, 0, 0, 0, 0, 0, 0, 0, 1, 2],
  SPAN: [7, 9, 11, 11, 11, 11, 11, 11, 11, 9, 7], TAMPERING: 4 * 2, WAIL: 3 * 50, BEAT_LO: 7, FIX: 120 * 50,
  MARGINS: [8, 39],
};

// Bank 1's lists: where each camera stands and where its table starts (16 bits, lo then hi), then the tables.
const SIGHT = readFileSync(join(ROOT, 'build/cams128-sight.bin'));
const list = (k) => Array.from({ length: CAMS.N }, (_, i) => SIGHT[2 * k * CAMS.N + i] | (SIGHT[(2 * k + 1) * CAMS.N + i] << 8));
export const CAM_AT = list(0).map((x, i) => ({ x, y: list(1)[i], ox: list(2)[i], oy: list(3)[i] }));
const tableOf = (i) => SIGHT.subarray(8 * CAMS.N + i * CAMS.TABLE, 8 * CAMS.N + (i + 1) * CAMS.TABLE);
/** A camera's kind: 0 (A, character 118) or 1 (B, 119), by which half of its tile it stands in. */
export const camKindOf = (i) => (CAM_AT[i].x & CAMS.KIND_B ? 1 : 0);

/**
 * Which camera sees (x, y), as watch looks it up: the last in the list whose table has the cell, else NONE_SEES;
 * none for which `blind` (the camera's index) is true.
 */
export function camSeeing(x, y, blind = () => false) {
  for (let i = CAMS.N - 1; i >= 0; i--) {
    if (blind(i)) continue;
    const dx = (x - CAM_AT[i].ox) & 0xffff, dy = (y - CAM_AT[i].oy) & 0xffff;
    if (dx >= CAMS.SIDE || dy >= CAMS.SIDE) continue;
    if (tableOf(i)[(dy >> 3) * 3 + (dx >> 6)] & (0x80 >> ((dx >> 3) & 7))) return i;
  }
  return CAMS.NONE_SEES;
}

/** |car.fwd| as watch takes it, from bank 1's copy of its high byte (assist.FAST) and its low. */
const speedOf = (car) => {
  const fwd = (car.fast << 8) | car.speedLo;
  return car.fast & 0x80 ? (0x10000 - fwd) & 0xffff : fwd;
};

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
    // Each camera's frames of alarm left, frames to its next beep, whether the last was high, and frames down (1:
    // until off screen); each kind's camera on screen, alarmed or down ($ff none), tampering's crime, a line to say,
    // the one said on tampering this pass, and those alarmed or down.
    for (const k of ['alarm', 'beatLeft', 'hi', 'down']) this[k] = new Array(CAMS.N).fill(0);
    Object.assign(this, { view: [0xff, 0xff], pending: 0, toSay: 0, tampered: 0, troubles: [] });
    // Bank 0's (status.asm): CAM_SEES, CAM_SAW, CAM_CRIME, cam_flat, cam_least.
    Object.assign(this, { sees: 0xff, saw: 0xff, crime: 0, flat: 0, least: 0 });
  }
  /**
   * cams.frame: one bottom interrupt's, after a pass of World `w`: the clock; each camera's countdowns (its alarm's
   * beeps, through `w`'s assist-model Sound, then down with a line); each kind's look.
   */
  frame(w) {
    if (!this.modern) {
      if (this.told !== 0xff) this.sees = this.told = 0xff;
      this.shown = [CAMS.NONE, CAMS.NONE];
      return;
    }
    this.clock = this.clock + 1 >= CAMS.PERIOD ? 0 : this.clock + 1;
    if (this.lineWait) this.lineWait--;
    for (let x = CAMS.N - 1; x >= 0; x--) if (this.sawWait[x]) this.sawWait[x]--;
    for (let i = this.troubles.length - 1; i >= 0; i--) {
      const x = this.troubles[i];
      if (this.down[x] > 1) this.down[x]--;
      else if (!this.down[x]) {
        if (!--this.alarm[x]) {
          this.down[x] = CAMS.FIX;
          this.toSay = (this.clock & 3) + CAMS.MSG_DOWN;
        } else if (!(this.beatLeft[x] = (this.beatLeft[x] - 1) & 255)) {
          this.hi[x] ^= 1;
          this.beatLeft[x] = this.hi[x] + CAMS.BEAT_LO;
          this.beep(w, x);
        }
      }
    }
    for (const k of [1, 0]) {
      let look = this.clock < CAMS.LIT_FOR ? CAMS.LIT : CAMS.UNLIT;
      if (this.flashing[k]) {
        this.flashing[k]--;
        const m = this.clock % CAMS.BEAT;
        look = m >= 19 || (m >= 7 && m <= 12) ? CAMS.LIT : CAMS.UNLIT;
      }
      const c = this.view[k]; // its camera on screen, alarmed or down: its own look
      if (c !== 0xff && this.down[c]) look = CAMS.DOWN;
      else if (c !== 0xff && this.alarm[c]) look = this.hi[c] ? CAMS.LIT : CAMS.UNLIT;
      this.shown[k] = look;
    }
  }
  /** cams.beep: camera x's beep, high or low, as loud as the player is near (heard at all within 512 pixels). */
  beep(w, x) {
    const [px, py] = w.playerAt ?? w.at, sum = quarters(CAM_AT[x].x - px, CAM_AT[x].y - py);
    const rate = sum === null ? 0 : loudness(sum);
    if (rate) w.assist?.sound.warble(rate, this.hi[x]);
  }
  /**
   * cams.watch, after a pass of World `w` on modern, `a` its driver assistance (assist-model.mjs) or null: who
   * sees the player; watching (the heat's time to cool afresh, unless its low byte is 0); reckless driving
   * (|car.fwd| over SPEEDING, or ON_PAVEMENT on the pavement, in a car, where a camera sees it, once in AGAIN
   * frames a camera: CAM_CRIME, once bank 0 has added the last); and a report of what boost saw (CAM_SAW): its
   * kind flashing, and a line if none for SAY_GAP frames, nothing has been said since, and nothing else to say.
   */
  watch(w, a) {
    this.upkeep(w);
    const [x, y] = w.playerAt ?? w.at, heat = w.heat, car = w.car;
    const now = camSeeing(x, y, (i) => this.alarm[i] || this.down[i]);
    if (this.tampered) { // (its line, said over the report's, starts the gap before another)
      this.tampered = 0;
      if (now !== 0xff && !this.lineWait) this.lineWait = CAMS.SAY_GAP;
    }
    if (now !== 0xff && heat.level && heat.cool & 255) heat.cool = CAMS.COOL;
    let caught = false;
    if (now !== 0xff && !w.player.on && !this.sawWait[now] && car.fast !== 0x80) {
      caught = speedOf(car) >= (car.ground === CAMS.PAVEMENT ? CAMS.ON_PAVEMENT : CAMS.SPEEDING) + 1;
    }
    this.sees = this.told = now;
    const saw = this.saw;
    this.saw = 0xff;
    if (this.crime) caught = false; // (once bank 0 has added the last: tampering's first, then reckless driving)
    else if (this.pending) [this.crime, this.pending, caught] = [this.pending, 0, false];
    else if (caught) this.crime = CAMS.RECKLESS;
    if (caught) this.sawWait[now] = CAMS.AGAIN;
    let msg = a ? a.msg : 0;
    if (saw !== 0xff) {
      this.flashing[camKindOf(saw & 0x1f)] = CAMS.FLASH;
      if (!this.lineWait) {
        this.lineWait = CAMS.SAY_GAP;
        if (!(saw & CAMS.SAID) && !msg) msg = CAMS.MSG_CAM + this.line;
      }
    }
    if (this.toSay && !msg) [msg, this.toSay] = [this.toSay, 0]; // (an alarm's line or a going down's)
    if (a) a.msg = msg;
    this.line = (this.line + 1) % CAMS.LINES;
  }
  /**
   * cams.upkeep, before sight (and sight's ram, where the program looks for it when no bullet flies): each alarmed
   * or down, the last tampered with first, back up once its FIX frames are over and it is 40 pixels off screen, else
   * on screen, 8 pixels to spare, its kind's camera; then each working, the last in the list first, rammed by the
   * car (in it, |car.fwd| at least KNOCK, the camera's foot in its body) or shot by a bullet of the player's (spent),
   * tampered with, and on screen its kind's camera.
   */
  upkeep(w) {
    this.view = [0xff, 0xff];
    const { x: wx, y: wy } = w.cam, [m0, m1] = CAMS.MARGINS;
    const left = [wx - m0, wy - m0, wx - m1, wy - m1], size = [VIEW_W + 16, VIEW_H + 16, VIEW_W + 79, VIEW_H + 79];
    const within = (c, m) => ((c.x - left[m]) & 0xffff) < size[m] && ((c.y - left[m + 1]) & 0xffff) < size[m + 1];
    const car = w.car, [px, py] = w.playerAt ?? w.at;
    const driving = !w.player.on && car.fast !== 0x80 && speedOf(car) >= CAMS.KNOCK;
    const cs = SIN[(car.lookDir + 64) & 255], sn = SIN[car.lookDir], n2 = 2 * CAMS.NEAR;
    // The player's bullets in flight: x less SHOT, and y, in whole pixels (the lowest in gun.asm's first).
    const shots = [];
    w.people.bullets.forEach((b, who) => {
      if (b.ticks && !b.own) shots.push({ who, x: ((b.x >> 8) - CAMS.SHOT) & 0xffff, y: (b.y >> 8) & 0xffff });
    });
    const hit = (c) => {
      const tx = (c.x - px + CAMS.NEAR) & 0xffff, ty = (c.y - py + CAMS.NEAR) & 0xffff;
      if (driving && tx <= n2 && ty <= n2) {
        const dx = tx - CAMS.NEAR, dy = ty - CAMS.NEAR;
        if (Math.abs(dx * cs + dy * sn) <= CAMS.BODY_U && Math.abs(dy * cs - dx * sn) <= CAMS.BODY_V) return true;
      }
      for (const s of shots) {
        const ax = (c.x - s.x) & 0xffff, ay = (c.y - s.y) & 0xffff;
        if (s.spent || ax >= 11 || ay >= 11 || ((ax - CAMS.BASE[ay]) & 255) >= CAMS.SPAN[ay]) continue;
        s.spent = true;
        w.people.bullets[s.who].ticks = 0;
        return true;
      }
      return false;
    };
    const show = (x) => {
      if (within(CAM_AT[x], 0)) this.view[camKindOf(x)] = x;
    };
    for (let i = this.troubles.length - 1; i >= 0; i--) {
      const x = this.troubles[i];
      if (this.down[x] === 1 && !within(CAM_AT[x], 2)) {
        this.down[x] = 0;
        this.troubles.splice(i, 1);
      } else show(x);
    }
    for (let x = CAMS.N - 1; x >= 0; x--) {
      if (!this.alarm[x] && !this.down[x] && hit(CAM_AT[x])) {
        this.tamper(x);
        show(x);
      }
    }
  }
  /**
   * cams.tamper: camera x's alarm, the crime for CAM_CRIME (at most 127 in all), one of three lines, and onto the
   * list of those alarmed or down.
   */
  tamper(x) {
    [this.alarm[x], this.beatLeft[x], this.hi[x]] = [CAMS.WAIL, 1, 0];
    this.pending = Math.min(0x7f, this.pending + CAMS.TAMPERING);
    this.toSay = this.tampered = CAMS.MSG_TAMPER + (this.line >= 3 ? this.line - 3 : this.line);
    this.troubles.push(x);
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
  /**
   * cams.renew: a new game in a fresh city after jail (play.mjs's freshCity; bank 1's next entry), as the
   * browser's placeCams: every camera up and working, none flashing, a line free at once. The clock and the line
   * go on.
   */
  renew() {
    Object.assign(this, { flashing: [0, 0], lineWait: 0, view: [0xff, 0xff] });
    Object.assign(this, { pending: 0, toSay: 0, tampered: 0, troubles: [] });
    for (const k of ['sawWait', 'alarm', 'beatLeft', 'hi', 'down']) this[k].fill(0);
  }
  /** status.asm's said128: something said over what boost left for bank 1 to say. */
  said() {
    if (this.saw !== 0xff) this.saw |= CAMS.SAID;
  }
  /** dial.asm's done, at the end of each pass: bank 1's crime added, if any, and the next police car at once. */
  done(heat) {
    if (!this.crime) return;
    const halves = this.crime;
    this.crime = 0;
    if (this.traffic) this.traffic.chaseWait = 0;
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
    const { shown, clock, flashing, lineWait, line, told, sawWait, alarm, beatLeft, hi, down, view } = this;
    const { pending, toSay, tampered, troubles, sees, saw, crime, flat, least } = this;
    return {
      shown: [...shown], clock, flashing: [...flashing], lineWait, line, told, sawWait: [...sawWait], alarm: [...alarm],
      beatLeft: [...beatLeft], hi: [...hi], down: [...down], view: [...view], pending, toSay, tampered,
      troubles: [...troubles], sees, saw, crime, flat, least, glyphs: this.glyphs,
    };
  }
}

/** The cameras in the program: bank 1's bytes, bank 0's, and characters 118 and 119 (L the game's labels). */
export async function readCams(vice, L, F) {
  const N = CAMS.N, e = 9 + 6 * N, b = await vice.read(F['cams.shown'], e + 6 + N, 'ram01');
  const z = await vice.read(L['status.CAM_SEES'], 5), list = (k) => [...b.subarray(9 + k * N, 9 + (k + 1) * N)];
  const downHi = list(5);
  return {
    shown: [b[0], b[1]], clock: b[2], flashing: [b[3], b[4]], lineWait: b[5] | (b[6] << 8), line: b[7], told: b[8],
    sawWait: list(0), alarm: list(1), beatLeft: list(2), hi: list(3), down: list(4).map((lo, i) => lo | (downHi[i] << 8)),
    view: [b[e], b[e + 1]], pending: b[e + 2], toSay: b[e + 3], tampered: b[e + 4],
    troubles: [...b.subarray(e + 6, e + 6 + Math.min(b[e + 5], N))],
    sees: z[0], saw: z[1], crime: z[2], flat: z[3], least: z[4], glyphs: [...(await vice.read(L.CAMS_GLYPHS, 16))],
  };
}
