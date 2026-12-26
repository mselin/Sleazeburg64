// SPDX-License-Identifier: GPL-2.0-or-later
// Emergency braking, one of the three in Sleazeburg128's driver assistance on modern (the design's "Cursed driver
// assistance"). This is the model of bank 1's half of it (src/brakes.asm), with the same whole-number sums in the
// same order, for the end-to-end tests to hold the program to.
//
// Once a pass of the main loop, in a car that has it going fast enough, forward or backwards, it looks the way the
// car goes for the nearest person, car or wall. What moves it always sees; what stands still, one time in three.
// What it sees it brakes for, just as hard as it must to stop 3 pixels short, and says so. At a stop it lets go, but
// the gas that way does nothing until it is let go of and pressed again; held on, it says to lift off.
//
// Start at Brakes.frame, which is what assist-model.mjs runs in its frame, after the roll, as assist.frame does.
// Then come seeing (saw), looking (look: people, then cars and walls) and how hard to brake (brakeFor). The game's
// half, which brakes the car as hard as this says and holds the gas after it, is car-model.mjs's engine
// (src/dial.asm's).
import { SIN, axisOf, box, hits } from './car-model.mjs';
import { lies } from './traffic-model.mjs';

/**
 * How it looks, in pixels: AHEAD and BACK, the speeds from which it looks forward and backwards (30 and 10 pixels a
 * second), and GOING, slower than which it has stopped; STEP, how far on the car is tried each time; STILL, a random
 * byte below which it sees what stands still; SEEN_FRAMES, the passes of nothing until it forgets what it saw; and
 * REACH_BACK, how far behind it looks past its bumper: its length.
 *
 * For people, in 1/256 pixel from the car's middle: FROM_AHEAD and FROM_BACK, where its reach starts; ACROSS, how far
 * to the side they can be; and BEHIND, what the distance to them is less by.
 *
 * How it brakes: to stop SHORT of what it sees, never as if there were less than LEAST to go (both in 1/256 pixel);
 * slower than SLOW, it lets the car roll out; HARD_AHEAD and HARD_BACK are the hardest it brakes, a frame. MSG_BRAKE
 * and MSG_LIFT are what it says (assist-model.mjs).
 */
export const B = {
  AHEAD: 154, BACK: 52, GOING: 3, STEP: 8, STILL: 90, SEEN_FRAMES: 50, REACH_BACK: 20,
  FROM_AHEAD: 3200, FROM_BACK: 2560, ACROSS: 0x880, BEHIND: 2944,
  SHORT: 768, LEAST: 64, SLOW: 26, HARD_AHEAD: 60, HARD_BACK: 27, MSG_BRAKE: 4, MSG_LIFT: 5,
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
const s16 = (v) => ((v & 0xffff) ^ 0x8000) - 0x8000;
/** `d`, if it is within `lim` either way, else null. */
const within = (d, lim) => (d >= -lim && d <= lim ? d : null);
/** How far it looks ahead at forward speed v (1/256 pixel a frame), in pixels past the bumper (brakes.reach_of). */
const reachOf = (v) => clamp(Math.floor((v * v) / 30720) + Math.floor((3 * v) / 256) + 4, 40, 76);
/** brakes.reach_tab: by the speed's 32nds of a pixel a frame, the top of each. */
const REACH_TAB = Array.from({ length: 64 }, (_, i) => reachOf(i * 32 + 31));
/** What it sees by `what`: people 1-4, a car's place in the traffic's tables + CAR, or a WALL. */
const CAR = 0x10, WALL = 0xff;
/** The places of the traffic's tables it looks at, and how fast a car must go to be one that moves. */
const PLACES = 6, MOVES = 52;

export class Brakes {
  constructor() {
    // Its bytes, in the program's order from brakes.way (state). First, what it is about:
    // way (1 ahead, 0xff behind), and u and v, the forward speed, and the speed the way it looks.
    Object.assign(this, { way: 0, ulo: 0, uhi: 0, vlo: 0, vhi: 0 });
    // What it saw last, whether it sees it and the passes to forgetting it, told (it said to let go of the gas),
    // left (1/256 pixel to stop in), and aborts (looks out of time).
    Object.assign(this, { seen: 0, sees: 0, forget: 0, told: 0, left: 0, aborts: 0 });
    // The look's: whether it found anything, how far (1/256 pixel), what, whether that moves, and its reach.
    Object.assign(this, { found: 0, dist: 0, what: 0, moving: 0, reach: 0 });
  }

  // ---------- once a pass ----------

  /**
   * brakes.frame: after a pass of World `w`'s, `assist` the Assist (its rnd, msg). On foot it lets go of everything.
   * It counts only a car that has it (bit 6) and that has moved since the last look.
   */
  frame(w, assist) {
    const car = w.car;
    if (w.player.on) {
      Object.assign(car, { wayOn: 0, brakeBy: 0, latch: 0, released: 0, tell: 0 });
      Object.assign(this, { seen: 0, forget: 0, told: 0, left: 0 });
      return;
    }
    if (!(car.assist & 0x40) || car.fast === 0x80) return;
    if (car.tell) {
      car.tell = 0;
      if (!this.told) [this.told, assist.msg] = [1, B.MSG_LIFT];
    }
    this.ulo = car.speedLo;
    this.uhi = car.fast;
    if (car.wayOn && this.keepOn(w, car)) return;
    this.detect(w, car, assist);
  }
  /**
   * It brakes already. Still going, it looks again for how far that is now, or if nothing is there any more, how far
   * it was less what it has gone since. False at a stop: it holds the gas that way, and is free to look (stop_it).
   */
  keepOn(w, car) {
    this.way = car.wayOn;
    this.setV();
    if (!(this.vhi & 0x80) && (this.vhi || this.vlo >= B.GOING)) {
      this.look(w);
      if (this.found) this.left = this.dist;
      else this.left = Math.max(0, this.left - this.v);
      car.brakeBy = this.brakeFor();
      return true;
    }
    Object.assign(car, { latch: car.wayOn, wayOn: 0, brakeBy: 0, released: 0 });
    this.told = 0;
    return false;
  }
  /** Going fast enough either way: is there something? What it saw is forgotten after a second of nothing. */
  detect(w, car, assist) {
    const u = s16((this.uhi << 8) | this.ulo);
    if (u >= B.AHEAD || u <= -B.BACK) {
      this.way = u > 0 ? 1 : 0xff;
      this.setV();
      this.look(w);
      if (this.found) return this.saw(car, assist);
    }
    if (this.forget && --this.forget) return;
    this.seen = 0;
  }
  /**
   * Something is there. Whether it sees it is decided once, when it is not what it saw last; if it does, it starts to
   * brake, and says so.
   */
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
  /** The speed the way it looks: `way` says which, and setV works it out from the forward speed. */
  get v() {
    return (this.vhi << 8) | this.vlo;
  }
  setV() {
    const u = (this.uhi << 8) | this.ulo, v = this.way & 0x80 ? -u & 0xffff : u;
    [this.vlo, this.vhi] = [v & 255, v >> 8];
  }

  // ---------- looking ----------

  /**
   * brakes.look: found, dist, what, moving (the nearest thing in the way), and reach, which grows with the speed
   * ahead. People first, as points; then the car itself is tried further and further on, against the walls and the
   * cars near.
   */
  look(w) {
    const car = w.car, dir = car.lookDir, back = this.way & 0x80 ? -1 : 1;
    // The way it looks, across and down, in 256ths; and how far its reach goes from the car's middle.
    const fx = back * SIN[(dir + 64) & 255], fy = back * SIN[dir];
    this.reach = back < 0 ? B.REACH_BACK : REACH_TAB[this.vhi >= 8 ? 63 : (this.vhi << 3) | (this.vlo >> 5)];
    const lim = (back < 0 ? B.FROM_BACK : B.FROM_AHEAD) + this.reach * 256;
    this.found = 0;
    this.lookForPeople(w.people.people, car, fx, fy, lim);
    const x = car.px & 0xffff, y = car.py & 0xffff;
    const cars = Brakes.carsNear(w.traffic.cars, x, y);
    const walls = !hits(x, y, dir); // unless the car is in one already (its three points)
    if (walls || cars.length) this.tryOn(this.hitAt(car, fx, fy, walls ? back : 0, cars));
  }
  /** People in its lane, the nearest (the first of the nearest, from the last), walking or lying. */
  lookForPeople(people, car, fx, fy, lim) {
    for (let i = people.length - 1; i >= 0; i--) {
      const p = people[i];
      if (!p.on) continue;
      const dx = within(s16(p.px - (car.px & 0xffff)), 89), dy = within(s16(p.py - (car.py & 0xffff)), 89);
      if (dx === null || dy === null) continue;
      const along = dx * fx + dy * fy, aside = dy * fx - dx * fy;
      if (along <= 0 || along >= lim) continue;
      if (aside <= -B.ACROSS || aside >= B.ACROSS) continue;
      const d = Math.max(0, along - B.BEHIND);
      if (this.found && d >= this.dist) continue;
      Object.assign(this, { found: 1, dist: d, moving: p.down | p.stall ? 0 : 1, what: i + 1 });
    }
  }
  /** Cars that might be in the way of the car at pixel (x, y): their boxes from there. Not one that has flooded. */
  static carsNear(cars, x, y) {
    return cars.slice(0, PLACES).flatMap((c, slot) => {
      if (!c.on || c.sink) return [];
      const cx = within(s16(c.px - x), 110), cy = within(s16(c.py - y), 110);
      if (cx === null || cy === null) return [];
      const [hx, hy] = lies(c) ? [6, 11] : [11, 6];
      const mov = (c.d ?? c.sp * 2) >= MOVES ? 1 : 0;
      return [{ xl: cx - hx, xh: cx + hx, yl: cy - hy, yh: cy + hy, what: slot | CAR, mov }];
    });
  }
  /**
   * What the car touches s pixels on, as a function of s: a wall, by the box round the point that leads, its front
   * or its back (`walls` 1 or -1; 0, not looked for), else one of `cars`, by the bumper's three points, its
   * middle, 10 ahead, and 5 to each side; or null.
   */
  hitAt(car, fx, fy, walls, cars) {
    const x = car.px & 0xffff, y = car.py & 0xffff, fracX = car.x & 255, fracY = car.y & 255;
    const [ax, ay] = axisOf(car.lookDir);
    const offx = [10 * fx + 5 * fy, 10 * fx, 10 * fx - 5 * fy], offy = [10 * fy - 5 * fx, 10 * fy, 10 * fy + 5 * fx];
    return (s) => {
      const ox = fracX + s * fx, oy = fracY + s * fy;
      if (walls && box(x + (ox >> 8) + walls * ax, y + (oy >> 8) + walls * ay)) return { what: WALL, mov: 0 };
      for (let t = 0; t < 3; t++) {
        const px = (ox + offx[t]) >> 8, py = (oy + offy[t]) >> 8;
        const c = cars.find((c) => c.xl <= px && px <= c.xh && c.yl <= py && py <= c.yh);
        if (c) return c;
      }
      return null;
    };
  }
  /**
   * The tries (`hit`: hitAt's): 2 pixels on, then every STEP, as far as its reach and 2, or till nothing could be
   * nearer than what is found. The first that hits is then found to the pixel, between the last try and this.
   */
  tryOn(hit) {
    for (let sd = 2; sd <= this.reach + 2; sd += B.STEP) {
      if (this.found && (this.dist >> 8) + B.STEP < sd) return;
      let h = hit(sd);
      if (!h) continue;
      let hi = sd, lo = Math.max(0, sd - B.STEP);
      for (let half = B.STEP / 2; half; half >>= 1) {
        const m = lo + half;
        if (m >= hi) continue;
        const at = hit(m);
        if (at) [hi, h] = [m, at];
        else lo = m;
      }
      if (!this.found || lo * 256 < this.dist) {
        Object.assign(this, { found: 1, dist: lo * 256, what: h.what, moving: h.mov });
      }
      return;
    }
  }

  // ---------- braking ----------

  /**
   * brakes.brake_for: how hard to brake, to stop SHORT short of `left` going v the way it looks: v squared over
   * twice the distance, less the drag the car has anyway (car.drag's v / 128), and never harder than it can.
   */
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
    const { way, ulo, uhi, vlo, vhi, seen, sees, forget, told, left, aborts, found, dist, what, moving,
      reach } = this;
    return [way, ulo, uhi, vlo, vhi, seen, sees, forget, told, left & 255, left >> 8, aborts, found, dist & 255,
      dist >> 8, what, moving, reach];
  }
}
