// SPDX-License-Identifier: GPL-2.0-or-later
// Big Honk, Sleazeburg's crime boss: a goose in shades who has the run of The Moat, the canal down the middle of the
// city and its two banks. This is the model of src/honk.asm, worked out again here so that the tests can hold the
// program to it frame by frame.
//
// He walks one of four ways, and picks another every so often, and whenever what is ahead stops being what he likes:
// the banks and the water, and a road (a bridge) only when he is ready to cross one. Nothing hurts him. A car that
// runs into him makes him flap, honk and run away from it for a second or so, and while he flaps nothing ruffles
// him again.
//
// Start at Honk.step, his part of a pass of the main loop. After it come how he picks a way (pick), what a car does
// to him (hits), and how he looks (show). His random numbers are his own, so the traffic's do not depend on him.
import { inARow } from './vice.mjs';
import { HONK_SPRITE, MAP_SIZE } from './game.mjs';
import { LOWEST } from './traffic-model.mjs';

/**
 * Where he is: on The Moat, from X0 to X1 (not included); X, Y is where a new game finds him, on the west bank. How
 * he goes, in 1/256 pixel a frame: WALK, 18 pixels a second, and RUN, 44, as he flaps, which is for FLAP frames. A
 * random byte below ROAD_ODDS, and he is ready to cross a road (three times in ten). REACH is how far ahead he looks,
 * in pixels. A car runs into him with its middle within HIT of his both ways, at RUN_OVER, 0.6 pixels a frame (a
 * traffic car's speed is in 1/128 pixel: TRAFFIC_RUN_OVER).
 */
export const H = {
  X0: 800, X1: 960, X: 808, Y: 840, WALK: 92, RUN: 225, FLAP: 60, ROAD_ODDS: 77, REACH: 9, HIT: 10,
  RUN_OVER: 154, TRAFFIC_RUN_OVER: 77, SPRITE: HONK_SPRITE, COLOUR: 1 | 0x80, // white, multicolour
};
/** Each way: 0 east, 1 south, 2 west, 3 north. */
const WAYS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const w16 = (v) => v & 0xffff;

/** The tile row % 12 at pixel y (16 bits), 0 and 1 being a road; null outside the city. As honk.row works it out. */
export function rowMod12(y) {
  const row = ((y >> 8) << 4 | (y & 255) >> 4) & 255;
  return row >= MAP_SIZE ? null : row % 12;
}

export class Honk {
  constructor() {
    // Positions in 1/256 pixel, 24 bits, as the program keeps them. wait: frames until he picks a way again; flap:
    // frames left of flapping; jay: the random byte that says whether he is ready to cross a road.
    Object.assign(this, { x: H.X << 8, y: H.Y << 8, way: 1, wait: 1, flap: 0, jay: 0, seed: 0x5a });
    this.seen = false; // shown the frame before (show)
    this.sound = undefined; // what honking played this frame: the SID's top pitch byte, null with the gate off
  }
  /** His middle, in pixels. */
  get px() {
    return (this.x >> 8) & 0xffff;
  }
  get py() {
    return (this.y >> 8) & 0xffff;
  }

  /**
   * One pass of the main loop, after the player's car, the traffic and the window `cam` have moved (the window
   * models in game.mjs). `cell` is the character the window was in before it moved: if it is in another one
   * now, the screen moves this frame, which leaves no time for him, and he stands still, his counts waiting too.
   */
  step(car, traffic, cam, cell) {
    if (((cam.x >> 3) ^ cell[0]) & 31 || ((cam.y >> 3) ^ cell[1]) & 31) return;
    if (!this.flap) this.hits(car, traffic);
    this.sound = undefined;
    if (this.flap) {
      this.flap--;
      this.sound = this.seen ? honkTone(this.flap) : null;
      if (this.ahead(this.way) !== null) this.move(H.RUN);
      return;
    }
    this.wait = (this.wait - 1) & 255;
    if (this.wait === 0 || !this.wants(this.way)) this.pick();
    this.move(H.WALK);
  }
  move(amount) {
    const d = this.way < 2 ? amount : -amount;
    if (this.way & 1) this.y = (this.y + d) & 0xffffff;
    else this.x = (this.x + d) & 0xffffff;
  }

  // ---------- which way ----------

  /**
   * Another way: the four in turn from a random one, the first he likes, the way back last. If he likes none, he is
   * made ready to cross a road, and with nothing even then he keeps going as he was.
   */
  pick() {
    this.jay = this.rnd();
    for (;;) {
      let t = this.rnd(), chosen = null;
      for (let k = 0; k < 4 && chosen === null; k++, t++) {
        t &= 3;
        if ((t ^ 2) !== this.way && this.wants(t)) chosen = t;
      }
      if (chosen === null && this.wants(this.way ^ 2)) chosen = this.way ^ 2;
      if (chosen !== null) {
        this.way = chosen;
        break;
      }
      if (this.jay === 0) break; // nothing at all: he keeps going as he was
      this.jay = 0;
    }
    this.wait = this.rnd() | 64;
  }
  /** Whether he likes what is ahead the way given: The Moat, but a road only if he is ready to cross one. */
  wants(way) {
    const m = this.ahead(way);
    return m !== null && (m >= 2 || this.jay < H.ROAD_ODDS);
  }
  /** What is REACH pixels ahead the way given: null off The Moat or outside the city, else its tile row % 12. */
  ahead(way) {
    const nx = w16(this.px + WAYS[way][0] * H.REACH), ny = w16(this.py + WAYS[way][1] * H.REACH);
    if (w16(nx - H.X0) >= H.X1 - H.X0) return null;
    return rowMod12(ny);
  }
  /** honk.rnd: an 8-bit linear feedback shift register. */
  rnd() {
    let a = this.seed << 1;
    if (a > 255) a = (a & 255) ^ 0x1d;
    return (this.seed = a);
  }

  // ---------- a car runs into him ----------

  /**
   * Has a car run into him: the player's car (car-model.mjs) going fast enough, or one of the traffic's? Those are
   * looked for only while he is near a bridge, the one place where one can reach him.
   */
  hits(car, traffic) {
    if (Math.abs(car.vx) >= H.RUN_OVER || Math.abs(car.vy) >= H.RUN_OVER) {
      const b = this.close(car.px & 0xffff, car.py & 0xffff);
      if (b) return this.struck(b);
    }
    const m = rowMod12(this.py);
    if (m >= 3 && m < 11) return;
    if (!traffic) return;
    for (let i = traffic.n - 1; i >= 0; i--) {
      const c = traffic.cars[i];
      if (!c.on || c.sp < H.TRAFFIC_RUN_OVER) continue;
      const b = this.close(c.px & 0xffff, c.py & 0xffff);
      if (b) return this.struck(b);
    }
  }
  /** He flaps, and turns away from the car, along the axis it is further off on (`bx`, `by`: close's). */
  struck([bx, by]) {
    this.flap = H.FLAP;
    const fx = Math.abs(bx - H.HIT), fy = Math.abs(by - H.HIT);
    this.way = fy > fx ? (by > H.HIT ? 3 : 1) : bx > H.HIT ? 2 : 0;
  }
  /** Where (ox, oy) is from him, as within gives it, or null if that is not close. */
  close(ox, oy) {
    const bx = Honk.within(ox - this.px);
    if (bx === null) return null;
    const by = Honk.within(oy - this.py);
    return by === null ? null : [bx, by];
  }
  /** Within HIT of him either way: the difference plus HIT (0 to 2 * HIT), else null. */
  static within(d) {
    const v = w16(d + H.HIT);
    return v <= 2 * H.HIT ? v : null;
  }

  // ---------- how he looks ----------

  /** What he lists for the multiplexer for the window `cam` (after the traffic): him, or nothing. */
  show(cam) {
    const t = w16(this.py - (cam.y - 10)), u = w16(this.px - (cam.x - 11));
    this.seen = !(t >= LOWEST || u > 326);
    if (!this.seen) return [];
    const across = this.way & 1 ? this.sway : 0, down = this.way & 1 ? 0 : this.sway;
    return [{ y: t + 34 + down, x: u + 8 + across, pointer: this.pointer, colour: H.COLOUR }];
  }
  /** The sway, 0 or 1 pixel across the way he goes, and the frame he is drawn with. */
  get sway() {
    return this.flap ? 0 : ((this.way & 1 ? this.py : this.px) >> 2) & 1;
  }
  get pointer() {
    return H.SPRITE + this.way * 2 + ((this.flap >> 2) & 1);
  }
  /** His state as the tests compare it. */
  get state() {
    return { x: this.x, y: this.y, way: this.way, wait: this.wait, flap: this.flap, jay: this.jay, seed: this.seed };
  }
}

/**
 * His honk as he flaps (honk.honking), with flap already counted down this frame: the SID's top pitch byte, or
 * null with the gate off. Two frames a step: the first blast, a gap, the second, then nothing.
 */
function honkTone(flap) {
  const v = flap >> 1;
  if (v < 22 || v === 26) return null;
  return v > 26 ? v - 5 : v - 3;
}

// ---------- the program's Big Honk ----------

/** The same, read from the program. */
export async function readHonk(vice, L) {
  inARow(L, 'honk.pos', 'honk.seed', 10, 'readHonk expects pos, way, wait, flap, jay and seed');
  const b = await vice.read(L['honk.pos'], 11);
  return { x: b[0] | (b[1] << 8) | (b[2] << 16), y: b[3] | (b[4] << 8) | (b[5] << 16), way: b[6], wait: b[7],
    flap: b[8], jay: b[9], seed: b[10] };
}

/** Put him somewhere, in the program and the model, with the rest of his state as given. */
export async function putHonk(vice, L, honk, fields) {
  Object.assign(honk, fields);
  const bytes = (v) => [v & 255, (v >> 8) & 255, v >> 16];
  await vice.write(L['honk.pos'], [...bytes(honk.x), ...bytes(honk.y)]);
  for (const f of ['way', 'wait', 'flap', 'jay', 'seed']) await vice.write(L[`honk.${f}`], [honk[f]]);
}
