// SPDX-License-Identifier: GPL-2.0-or-later
// Sleazeburg128's GAGGLE cameras: the model of src/cams.asm, in bank 1, and of its bytes in bank 0 (src/status.asm's
// boost and said128, src/dial.asm's done), worked out again here so that the tests hold the program to it frame by
// frame.
//
// On modern, seventeen cameras stand on the pavements. Each sees the cells its table has (build/cams128-sight.bin).
// While one sees the player, a crime counts half again and calls the next police car at once, the heat does not cool,
// and driving recklessly is a crime of its own. A camera that has seen a crime flashes and says a line. It can be
// rammed or shot: then it beeps, which is a crime too, and goes dark for two minutes. Alarmed or down it sees
// nothing. On classic they are only pavement.
//
// It runs in three places, and so do the parts here, after the tables of what they see:
//
//   Every frame               frame: a clock, each camera's countdowns, and how they look
//   After a pass, on modern   watch: upkeep and tampering first, then who sees the player, and the report. In the
//                             fresh frame's bottom interrupt, after emergency braking's look and before the driver
//                             assistance's count
//   In the game, in bank 0    boost at every crime, said when a line is said over theirs, done at a pass's end
//
// How they look costs one character each: 118 for the cameras of kind A and 119 for kind B, whose glyphs bank 1 draws
// (CAMS_GLYPHS in bank 0). So all of a kind look the same, and one on the screen that is alarmed or down gives its
// kind its own look. A look is an offset into build/cams128.bin (tools/cams.mjs's CAM_LOOKS, 16 bytes each, kind A's
// 8 then kind B's).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './vice.mjs';
import { VIEW_H, VIEW_W, assets128 } from './game.mjs';
import { SIN } from './car-model.mjs';
import { loudness, quarters } from './assist-model.mjs';

/**
 * How they look: the clock's round (PERIOD) and its frames with the light lit; a report's flashing, lit in frames
 * 7-12 and 19-24 of each BEAT of the clock, for FLASH frames; the looks; and NOT_YET, none drawn yet.
 *
 * There are N. Each sees a square of CELLS by CELLS cells of 8 pixels, SIDE pixels wide, in TABLE bytes. KIND_B is
 * the bit of x that says which half of its tile it stands in. No camera sees the player: NONE_SEES.
 *
 * Reckless driving is faster than SPEEDING (1/256 pixel a frame), or on a tile of kind PAVEMENT, than ON_PAVEMENT; a
 * crime of 2 (in halves, as every crime), once in AGAIN frames a camera. COOL is the heat's time to cool, put back
 * while one sees the player (heat-model.mjs).
 *
 * What it says: the first line of a report, on tampering, and going dark (MSG_...); the report's LINES; SAY_GAP, the
 * frames before another; and SAID, the mark on CAM_SAW that something has been said since.
 *
 * Ramming one: at speed KNOCK, with its foot in the car's body, looked at within NEAR of the car's middle either way;
 * BODY_U and BODY_V are half the body's length and width, in 1/256 pixel.
 */
export const CAMS = {
  PERIOD: 100, LIT_FOR: 34, BEAT: 25, NONE: 0, UNLIT: 16, LIT: 32, DOWN: 48, NOT_YET: 0xff, NONE_SEES: 0xff,
  N: 17, CELLS: 24, SIDE: 192, TABLE: 72, KIND_B: 8, PAVEMENT: 4,
  SPEEDING: 640, ON_PAVEMENT: 307, RECKLESS: 2 * 2, AGAIN: 4 * 50, FLASH: 50, SAY_GAP: 6 * 50, LINES: 6,
  MSG_CAM: 12, MSG_TAMPER: 18, MSG_DOWN: 21, COOL: 9 * 50, SAID: 0x40,
  KNOCK: 77, NEAR: 13, BODY_U: 2944, BODY_V: 1792,
  // Shooting one: a bullet within 6 pixels of the point SHOT up from its foot, a circle as each row's first pixel
  // across and how many.
  SHOT: 5, BASE: [2, 1, 0, 0, 0, 0, 0, 0, 0, 1, 2], SPAN: [7, 9, 11, 11, 11, 11, 11, 11, 11, 9, 7],
  // Either is a crime of 4, and starts WAIL frames of beeps, BEAT_LO and one more frames apart in turn; then it is
  // down for FIX frames.
  TAMPERING: 4 * 2, WAIL: 3 * 50, BEAT_LO: 7, FIX: 120 * 50,
  // The window's margins, in pixels: on the screen within the first, and far enough off it to come back up past the
  // second.
  MARGINS: [8, 39],
};

// ---------- where they stand, and what they see ----------
// Bank 1's lists: where each camera stands and where its table starts (16 bits, lo then hi), then the tables.

const SIGHT = readFileSync(join(ROOT, 'build/cams128-sight.bin'));
const list = (k) => Array.from({ length: CAMS.N },
  (_, i) => SIGHT[2 * k * CAMS.N + i] | (SIGHT[(2 * k + 1) * CAMS.N + i] << 8));
export const CAM_AT = list(0).map((x, i) => ({ x, y: list(1)[i], ox: list(2)[i], oy: list(3)[i] }));
const tableOf = (i) => SIGHT.subarray(8 * CAMS.N + i * CAMS.TABLE, 8 * CAMS.N + (i + 1) * CAMS.TABLE);
/** A camera's kind: 0 (A, character 118) or 1 (B, 119), by which half of its tile it stands in. */
const camKindOf = (i) => (CAM_AT[i].x & CAMS.KIND_B ? 1 : 0);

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

// ---------- the cameras ----------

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
    Object.assign(this, { shown: [CAMS.NOT_YET, CAMS.NOT_YET], clock: 0, flashing: [0, 0] });
    Object.assign(this, { lineWait: 0, line: 0, told: 0xff });
    this.sawWait = new Array(CAMS.N).fill(0);
    // Tampering's: each camera's frames of alarm left, frames to its next beep, whether the last was high, and frames
    // down (1: until off screen).
    for (const k of ['alarm', 'beatLeft', 'hi', 'down']) this[k] = new Array(CAMS.N).fill(0);
    // Each kind's camera on screen, alarmed or down ($ff none), tampering's crime, a line to say, the one said on
    // tampering this pass, and those alarmed or down, in the order tampered with, which the countdowns and upkeep
    // go through last first.
    Object.assign(this, { view: [0xff, 0xff], pending: 0, toSay: 0, tampered: 0, troubles: [] });
    // Bank 0's (status.asm): CAM_SEES, CAM_SAW, CAM_CRIME, cam_flat, cam_least.
    Object.assign(this, { sees: 0xff, saw: 0xff, crime: 0, flat: 0, least: 0 });
  }

  // ---------- every frame ----------

  /** cams.frame: one bottom interrupt's, after a pass of World `w`: the clock, the countdowns, each kind's look. */
  frame(w) {
    if (!this.modern) {
      if (this.told !== 0xff) this.sees = this.told = 0xff;
      this.shown = [CAMS.NONE, CAMS.NONE];
      return;
    }
    this.clock = this.clock + 1 >= CAMS.PERIOD ? 0 : this.clock + 1;
    if (this.lineWait) this.lineWait--;
    for (let x = CAMS.N - 1; x >= 0; x--) if (this.sawWait[x]) this.sawWait[x]--;
    for (let i = this.troubles.length - 1; i >= 0; i--) this.countDown(w, this.troubles[i]);
    this.shown = [this.look(0), this.look(1)];
  }
  /** A frame of camera x, alarmed or down: a beep on its beat, down with a line when the alarm ends, then its FIX. */
  countDown(w, x) {
    if (this.down[x]) {
      if (this.down[x] > 1) this.down[x]--;
      return;
    }
    if (!--this.alarm[x]) {
      this.down[x] = CAMS.FIX;
      this.toSay = (this.clock & 3) + CAMS.MSG_DOWN;
      return;
    }
    this.beatLeft[x] = (this.beatLeft[x] - 1) & 255;
    if (this.beatLeft[x]) return;
    this.hi[x] ^= 1;
    this.beatLeft[x] = this.hi[x] + CAMS.BEAT_LO;
    this.beep(w, x);
  }
  /**
   * cams.beep: camera x's beep, high or low, as loud as the player is near (heard at all within 512 pixels), through
   * `w`'s assist-model Sound.
   */
  beep(w, x) {
    const [px, py] = w.playerAt ?? w.at, sum = quarters(CAM_AT[x].x - px, CAM_AT[x].y - py);
    const rate = sum === null ? 0 : loudness(sum);
    if (rate) w.assist?.sound.warble(rate, this.hi[x]);
  }
  /**
   * How the cameras of kind k look this frame: the light by the clock, or flashing; but if one of them on the screen
   * is down or alarmed, as that one does, its light lit with each high beep.
   */
  look(k) {
    let lit = this.clock < CAMS.LIT_FOR;
    if (this.flashing[k]) {
      this.flashing[k]--;
      const m = this.clock % CAMS.BEAT;
      lit = m >= 19 || (m >= 7 && m <= 12);
    }
    const c = this.view[k];
    if (c !== 0xff && this.down[c]) return CAMS.DOWN;
    if (c !== 0xff && this.alarm[c]) lit = this.hi[c];
    return lit ? CAMS.LIT : CAMS.UNLIT;
  }

  // ---------- after a pass, on modern ----------

  /**
   * cams.watch, after a pass of World `w` on modern, `a` its driver assistance (assist-model.mjs) or null.
   *
   * Who sees the player goes to bank 0 for boost (CAM_SEES). While one does, the heat's time to cool starts afresh,
   * unless its low byte is 0. Reckless driving where a camera sees it, in a car (|car.fwd| over SPEEDING, or
   * ON_PAVEMENT on the pavement), is a crime once in AGAIN frames a camera. A crime goes to bank 0 (CAM_CRIME) once
   * that has added the last: tampering's first. Then a report of what boost saw (CAM_SAW).
   */
  watch(w, a) {
    this.upkeep(w);
    const [x, y] = w.playerAt ?? w.at, heat = w.heat;
    const now = camSeeing(x, y, (i) => this.alarm[i] || this.down[i]);
    if (this.tampered) { // (its line, said over the report's, starts the gap before another)
      this.tampered = 0;
      if (now !== 0xff && !this.lineWait) this.lineWait = CAMS.SAY_GAP;
    }
    if (now !== 0xff && heat.level && heat.cool & 255) heat.cool = CAMS.COOL;
    this.sees = this.told = now;
    if (!this.crime) {
      if (this.pending) [this.crime, this.pending] = [this.pending, 0];
      else if (now !== 0xff && !this.sawWait[now] && this.reckless(w)) {
        this.crime = CAMS.RECKLESS;
        this.sawWait[now] = CAMS.AGAIN;
      }
    }
    this.report(a);
  }
  /** Too fast for where the car is: `w`'s player is in it, and car.update has run since the last look. */
  reckless({ player, car }) {
    if (player.on || car.fast === 0x80) return false;
    return speedOf(car) > (car.ground === CAMS.PAVEMENT ? CAMS.ON_PAVEMENT : CAMS.SPEEDING);
  }
  /**
   * What boost saw: that camera's kind flashes, and says a line, if there was none for SAY_GAP frames, nothing has
   * been said since, and there is nothing else to say (`a`'s msg). Then an alarm's line, or a going down's, waits
   * for a pass with nothing else to say too.
   */
  report(a) {
    const saw = this.saw;
    this.saw = 0xff;
    let msg = a ? a.msg : 0;
    if (saw !== 0xff) {
      this.flashing[camKindOf(saw & 0x1f)] = CAMS.FLASH;
      if (!this.lineWait) {
        this.lineWait = CAMS.SAY_GAP;
        if (!(saw & CAMS.SAID) && !msg) msg = CAMS.MSG_CAM + this.line;
      }
    }
    if (this.toSay && !msg) [msg, this.toSay] = [this.toSay, 0];
    if (a) a.msg = msg;
    this.line = (this.line + 1) % CAMS.LINES;
  }

  // ---------- tampering ----------

  /**
   * cams.upkeep, before sight (and sight's ram, where the program looks for it when no bullet flies). Each alarmed
   * or down, the last tampered with first, is back up once its FIX frames are over and it is 40 pixels off screen,
   * and else, on screen, 8 pixels to spare, its kind's camera. Then each working, the last in the list first, is
   * tampered with if the car rams it or a bullet of the player's hits it, and on screen its kind's camera.
   */
  upkeep(w) {
    this.view = [0xff, 0xff];
    const [onScreen, offScreen] = CAMS.MARGINS;
    const show = (x) => {
      if (Cams.within(w.cam, CAM_AT[x], onScreen, VIEW_W + 16, VIEW_H + 16)) this.view[camKindOf(x)] = x;
    };
    for (let i = this.troubles.length - 1; i >= 0; i--) {
      const x = this.troubles[i];
      if (this.down[x] === 1 && !Cams.within(w.cam, CAM_AT[x], offScreen, VIEW_W + 79, VIEW_H + 79)) {
        this.down[x] = 0;
        this.troubles.splice(i, 1);
      } else show(x);
    }
    const shots = Cams.shots(w);
    for (let x = CAMS.N - 1; x >= 0; x--) {
      if (this.alarm[x] || this.down[x]) continue;
      if (!Cams.rams(w, CAM_AT[x]) && !Cams.isShot(shots, CAM_AT[x])) continue;
      this.tamper(x);
      show(x);
    }
  }
  /** Whether `c` is in the window `cam` with `margin` round it, `width` by `height` in all. */
  static within(cam, c, margin, width, height) {
    return ((c.x - cam.x + margin) & 0xffff) < width && ((c.y - cam.y + margin) & 0xffff) < height;
  }
  /** Whether the player's car rams a camera at `c`: going KNOCK or more, the camera's foot in its body. */
  static rams(w, c) {
    const car = w.car, [px, py] = w.playerAt ?? w.at;
    if (w.player.on || car.fast === 0x80 || speedOf(car) < CAMS.KNOCK) return false;
    const tx = (c.x - px + CAMS.NEAR) & 0xffff, ty = (c.y - py + CAMS.NEAR) & 0xffff;
    if (tx > 2 * CAMS.NEAR || ty > 2 * CAMS.NEAR) return false;
    const dx = tx - CAMS.NEAR, dy = ty - CAMS.NEAR;
    const cs = SIN[(car.lookDir + 64) & 255], sn = SIN[car.lookDir];
    return Math.abs(dx * cs + dy * sn) <= CAMS.BODY_U && Math.abs(dy * cs - dx * sn) <= CAMS.BODY_V;
  }
  /** The player's bullets in flight: x less SHOT, and y, in whole pixels (the lowest in gun.asm's first). */
  static shots(w) {
    return w.people.bullets.filter((b) => b.ticks && !b.own)
      .map((bullet) => ({ bullet, x: ((bullet.x >> 8) - CAMS.SHOT) & 0xffff, y: (bullet.y >> 8) & 0xffff }));
  }
  /** Whether one of `shots` hits a camera at `c`; that bullet is spent. */
  static isShot(shots, c) {
    for (const s of shots) {
      const ax = (c.x - s.x) & 0xffff, ay = (c.y - s.y) & 0xffff;
      if (!s.bullet.ticks || ax >= 11 || ay >= 11 || ((ax - CAMS.BASE[ay]) & 255) >= CAMS.SPAN[ay]) continue;
      s.bullet.ticks = 0;
      return true;
    }
    return false;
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

  // ---------- in the game, in bank 0 ----------

  /**
   * status.asm's boost, at the start of every heat_a: `halves` of a crime the camera that sees the player sees
   * count half again (rounded up), leave the camera in CAM_SAW, and call the next police car at once (the browser's
   * hurry); not a top-up to a level (`flat`: police.asm's add_flat). At least `least` either way (jack_heat's).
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
  /** dial.asm's done, at the end of each pass: bank 1's crime added, if any, and the next police car at once. */
  done(heat) {
    if (!this.crime) return;
    const halves = this.crime;
    this.crime = 0;
    if (this.traffic) this.traffic.chaseWait = 0;
    heat.add(halves);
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

  // ---------- the picture, and the program's cameras ----------

  /** Characters 118 and 119 as they are now: each kind's as drawn, or the city's own (the pavement) before that. */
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
  /** As the tests compare them. */
  get state() {
    const { shown, clock, flashing, lineWait, line, told, sawWait, alarm, beatLeft, hi, down, view } = this;
    const { pending, toSay, tampered, troubles, sees, saw, crime, flat, least } = this;
    return {
      shown: [...shown], clock, flashing: [...flashing], lineWait, line, told, sawWait: [...sawWait],
        alarm: [...alarm],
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
    sawWait: list(0), alarm: list(1), beatLeft: list(2), hi: list(3),
      down: list(4).map((lo, i) => lo | (downHi[i] << 8)),
    view: [b[e], b[e + 1]], pending: b[e + 2], toSay: b[e + 3], tampered: b[e + 4],
    troubles: [...b.subarray(e + 6, e + 6 + Math.min(b[e + 5], N))],
    sees: z[0], saw: z[1], crime: z[2], flat: z[3], least: z[4], glyphs: [...(await vice.read(L.CAMS_GLYPHS, 16))],
  };
}
