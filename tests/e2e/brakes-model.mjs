// SPDX-License-Identifier: GPL-2.0-or-later
// A model of Sleazeburg128's emergency braking on modern (the design's "Cursed driver assistance"), bank 1's half
// (src/brakes.asm), for the end-to-end tests to hold the program to: the same whole-number sums in the same order.
// The game's half, which brakes the car as hard as this says and holds the gas after it, is car-model.mjs's
// engine (src/dial.asm's engine). assist-model.mjs runs it in its frame, after the roll, as assist.frame does.
import { SIN, axisOf, box, hits } from './car-model.mjs';

export const B = {
  AHEAD: 154, BACK: 52, GOING: 3, STEP: 8, STILL: 90, SEEN_FRAMES: 50, REACH_BACK: 20,
  FROM_AHEAD: 3200, FROM_BACK: 2560, ACROSS: 0x880, BEHIND: 2944, SHORT: 768, LEAST: 64, SLOW: 26,
  HARD_AHEAD: 60, HARD_BACK: 27, MSG_BRAKE: 4, MSG_LIFT: 5,
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** How far it looks ahead at forward speed v (1/256 pixel a frame), in pixels past the bumper (brakes.reach_of). */
export const reachOf = (v) => clamp(Math.floor((v * v) / 30720) + Math.floor((3 * v) / 256) + 4, 40, 76);
/** brakes.reach_tab: by the speed's 32nds of a pixel a frame, the top of each. */
export const REACH_TAB = Array.from({ length: 64 }, (_, i) => reachOf(i * 32 + 31));
const s16 = (v) => ((v & 0xffff) ^ 0x8000) - 0x8000;

export class Brakes {
  constructor() {
    // Its bytes from brakes.way (state): way (1 ahead, 0xff behind), u and v (the forward speed, and the speed
    // the way it looks), what it saw last, whether it sees it and the passes to forgetting it, told (it said to
    // let go of the gas), left (1/256 pixel to stop in), aborts (looks out of time), and the look's: found,
    // dist, what (people 1-4, cars 0x10 + their place, a wall 0xff), moving, reach.
    Object.assign(this, { way: 0, ulo: 0, uhi: 0, vlo: 0, vhi: 0, seen: 0, sees: 0, forget: 0, told: 0, left: 0, aborts: 0 });
    Object.assign(this, { found: 0, dist: 0, what: 0, moving: 0, reach: 0 });
  }
  /** brakes.afoot: on foot, none of it, and afresh in the next car (and in a new game: assist-model.mjs's afresh). */
  afoot(car) {
    Object.assign(car, { wayOn: 0, brakeBy: 0, latch: 0, released: 0, tell: 0 });
    Object.assign(this, { seen: 0, forget: 0, told: 0, left: 0 });
  }
  /** brakes.frame: after a pass of World `w`'s, `assist` the Assist (its rnd, msg). */
  frame(w, assist) {
    const car = w.car;
    if (w.player.on) return this.afoot(car);
    if (!(car.assist & 0x40) || car.fast === 0x80) return;
    if (car.tell) {
      car.tell = 0;
      if (!this.told) [this.told, assist.msg] = [1, B.MSG_LIFT];
    }
    this.ulo = car.speedLo;
    this.uhi = car.fast;
    if (car.wayOn) {
      this.way = car.wayOn;
      this.setV();
      if (!(this.vhi & 0x80) && (this.vhi || this.vlo >= B.GOING)) {
        this.look(w);
        if (this.found) this.left = this.dist;
        else this.left = Math.max(0, this.left - this.v);
        car.brakeBy = this.brakeFor();
        return;
      }
      Object.assign(car, { latch: car.wayOn, wayOn: 0, brakeBy: 0, released: 0 }); // (stop_it)
      this.told = 0;
    }
    // detect: forward fast enough, or backwards
    const u = s16((this.uhi << 8) | this.ulo);
    if (u >= B.AHEAD || u <= -B.BACK) {
      this.way = u > 0 ? 1 : 0xff;
      this.setV();
      this.look(w);
      if (this.found) return this.saw(car, assist);
    }
    // nothing: forgotten after a second of nothing
    if (this.forget && --this.forget) return;
    this.seen = 0;
  }
  saw(car, assist) {
    if (this.what !== this.seen) {
      this.seen = this.what;
      this.sees = this.moving || assist.rnd.next() < B.STILL ? 1 : 0;
    }
    this.forget = B.SEEN_FRAMES;
    if (!this.sees) return;
    Object.assign(car, { wayOn: this.way, latch: 0 });
    this.left = this.dist;
    assist.msg = B.MSG_BRAKE;
    car.brakeBy = this.brakeFor();
  }
  get v() {
    return (this.vhi << 8) | this.vlo;
  }
  setV() {
    const u = (this.uhi << 8) | this.ulo, v = this.way & 0x80 ? -u & 0xffff : u;
    [this.vlo, this.vhi] = [v & 255, v >> 8];
  }
  /** brakes.look: found, dist, what, moving (the nearest thing in the way), and reach. */
  look(w) {
    const car = w.car, dir = car.lookDir, back = this.way & 0x80 ? -1 : 1;
    const fx = back * SIN[(dir + 64) & 255], fy = back * SIN[dir];
    let lim;
    if (back > 0) {
      this.reach = REACH_TAB[this.vhi >= 8 ? 63 : (this.vhi << 3) | (this.vlo >> 5)];
      lim = B.FROM_AHEAD + this.reach * 256;
    } else {
      this.reach = B.REACH_BACK;
      lim = B.FROM_BACK + B.REACH_BACK * 256;
    }
    this.found = 0;
    const cpx = car.px & 0xffff, cpy = car.py & 0xffff;
    const near = (d, lim) => (d >= -lim && d <= lim ? d : null);
    // People in its lane, the nearest (the first of the nearest, from the last).
    const people = w.people.people;
    for (let i = people.length - 1; i >= 0; i--) {
      const p = people[i];
      if (!p.on) continue;
      const dx = near(s16(p.px - cpx), 89), dy = near(s16(p.py - cpy), 89);
      if (dx === null || dy === null) continue;
      const along = dx * fx + dy * fy;
      if (along <= 0 || along >= lim) continue;
      const aside = dy * fx - dx * fy;
      if (aside <= -B.ACROSS || aside >= B.ACROSS) continue;
      const d = Math.max(0, along - B.BEHIND);
      if (this.found && d >= this.dist) continue;
      Object.assign(this, { found: 1, dist: d, moving: p.down | p.stall ? 0 : 1, what: i + 1 });
    }
    // Walls, unless the car is in one already (its three points), and then by the box round the point that
    // leads, the front or the back; cars that might be in the way, their boxes from the car.
    const walls = !hits(cpx, cpy, dir), [ax, ay] = axisOf(dir);
    const cand = [];
    w.traffic.cars.forEach((c, slot) => {
      if (slot >= 6 || !c.on || c.sink) return;
      const cx = near(s16(c.px - cpx), 110), cy = near(s16(c.py - cpy), 110);
      if (cx === null || cy === null) return;
      const [hx, hy] = c.dir & 1 ? [6, 11] : [11, 6];
      cand.push({ xl: cx - hx, xh: cx + hx, yl: cy - hy, yh: cy + hy, id: slot | 0x10, mov: (c.d ?? c.sp * 2) >= 52 ? 1 : 0 });
    });
    if (!walls && !cand.length) return;
    // The bumper's points: 10 ahead, and 5 to each side.
    const offx = [10 * fx + 5 * fy, 10 * fx, 10 * fx - 5 * fy], offy = [10 * fy - 5 * fx, 10 * fy, 10 * fy + 5 * fx];
    const fracX = car.x & 255, fracY = car.y & 255;
    const hit = (s) => {
      const ox = fracX + s * fx, oy = fracY + s * fy;
      if (walls && box(cpx + (ox >> 8) + back * ax, cpy + (oy >> 8) + back * ay)) return { what: 0xff, mov: 0 };
      for (let t = 0; t < 3; t++) {
        const ptx = (ox + offx[t]) >> 8, pty = (oy + offy[t]) >> 8;
        const c = cand.find((c) => c.xl <= ptx && ptx <= c.xh && c.yl <= pty && pty <= c.yh);
        if (c) return { what: c.id, mov: c.mov };
      }
      return null;
    };
    // The tries: 2 pixels on, then every STEP, as far as its reach and 2, or till nothing could be nearer.
    for (let sd = 2; ; sd += B.STEP) {
      if (this.reach + 2 < sd) return;
      if (this.found && (this.dist >> 8) + B.STEP < sd) return;
      let h = hit(sd);
      if (!h) continue;
      // Where, to the pixel, between the last try and this.
      let hi = sd, lo = Math.max(0, sd - B.STEP);
      for (let half = B.STEP / 2; half; half >>= 1) {
        const m = lo + half;
        if (m >= hi) continue;
        const at = hit(m);
        if (at) [hi, h] = [m, at];
        else lo = m;
      }
      if (!this.found || lo * 256 < this.dist) Object.assign(this, { found: 1, dist: lo * 256, what: h.what, moving: h.mov });
      return;
    }
  }
  /** brakes.brake_for: how hard to brake, to stop SHORT short of `left` going v the way it looks. */
  brakeFor() {
    const v = this.v;
    if (v < B.SLOW) return 0;
    const vc = this.vhi >= 8 ? 2047 : v;
    const dv = (2 * (this.left < B.SHORT ? B.LEAST : Math.max(B.LEAST, this.left - B.SHORT))) & 0xffff;
    const n = vc * vc;
    let r;
    if (n >= dv * 128) r = 127;
    else {
      r = Math.floor(n / dv) - (vc >> 7);
      if (r <= 0) return 1;
    }
    return Math.min(r, this.way & 0x80 ? B.HARD_BACK : B.HARD_AHEAD);
  }
  /** Its bytes from brakes.way, as readAssist reads them. */
  get state() {
    const { way, ulo, uhi, vlo, vhi, seen, sees, forget, told, left, aborts, found, dist, what, moving, reach } = this;
    return [way, ulo, uhi, vlo, vhi, seen, sees, forget, told, left & 255, left >> 8, aborts, found, dist & 255, dist >> 8, what, moving, reach];
  }
}
