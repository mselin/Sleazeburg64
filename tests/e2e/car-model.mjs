// SPDX-License-Identifier: GPL-2.0-or-later
// The car's handling, as src/car.asm does it, in JavaScript: the same integer sums in the same order, so the
// tests can hold the program to it frame by frame. See src/car.asm for what the numbers mean.
import { MAP_PIXELS, MAP_SIZE, assets } from './game.mjs';

export const C = {
  ACCEL: 18, BRAKE: 40, REVERSE: 11, HANDBRAKE: 22, COAST: 5, TOP: 1024, TOP_BACK: 410, BRAKING: 26,
  GRIP: 50, GRIP_BRAKING: 30, GRIP_HAND: 14, TURN_SPEED: 280, SETTLE_NEAR: 0x800, SETTLE_SLOW: 58, SETTLE_LEAST: 17, SETTLE_MOST: 104, EDGE: 8, FAR: 11, WALL: 1, GRASS: 2,
};
export const SIN = Array.from({ length: 256 }, (_, a) => Math.round(256 * Math.sin((a * Math.PI) / 128)));
const COS = (a) => SIN[(a + 64) & 255];
export const AXIS = Array.from({ length: 16 }, (_, k) => [Math.round(6 * Math.cos((k * Math.PI) / 8)), Math.round(6 * Math.sin((k * Math.PI) / 8))]);
const mul = (v, s) => Math.trunc((v * s) / 256) | 0; // | 0: no -0
const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
const shrink = (v, k) => v - sign(v) * Math.min(Math.abs(v), k);
const kindAt = (x, y) => assets.tiles[1280 + assets.map[(y >> 4) * MAP_SIZE + (x >> 4)]];
/** In the water (water.asm): by thirds of the car in it, acceleration, top speed and top speed backwards. */
export const WADE = { ACCEL: [18, 14, 11, 7], TOP: [1024, 785, 546, 307] };
WADE.BACK = WADE.TOP.map((t) => Math.floor((t * 2) / 5));
export const direction16 = (angle) => (((angle >> 8) + 8) >> 4) & 15;
/** The most turn for a unit of grip, by the speed in sixteenths of a pixel a frame (car.most_turn), times 4. */
export const MOST_TURN = Array.from({ length: 65 }, (_, s) => Math.min(255, Math.trunc((4 * 10430.378) / (16 * s + 8) + 0.5)));

/** Whether the box round pixel (x, y), 4 each way, touches a wall or the edge (car.box). */
export function box(x, y) {
  for (const [dx, dy] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
    const px = x + dx, py = y + dy;
    if (px < 0 || py < 0 || px >= MAP_PIXELS || py >= MAP_PIXELS) return true;
    if (kindAt(px, py) === C.WALL) return true;
  }
  return false;
}

/** The car's axis, 6 pixels along it, for direction a (0-255): car.hits's. */
export const axisOf = (a) => AXIS[(((a + 8) & 255) >> 4) & 15];

/** Whether a car centred at pixel (x, y) facing direction a (0-255) touches a wall or the edge. */
export function hits(x, y, a) {
  const [ox, oy] = axisOf(a);
  return [0, -1, 1].some((t) => box(x + t * ox, y + t * oy));
}

export class Car {
  /** What the tyres hold sideways at forward speed f: less on the handbrake, braking, on grass, in the water. */
  grip(f, thr, hand) {
    let grip = hand ? C.GRIP_HAND : thr < 0 && f > C.BRAKING ? C.GRIP_BRAKING : C.GRIP;
    if (kindAt(this.px, this.py) === C.GRASS) grip = (grip * 9) >> 4;
    return grip - this.wet * Math.floor(grip / 6);
  }
  /** A car at pixel (x, y), facing east, standing still. */
  constructor(x, y) {
    // wet: thirds of it in the water, as water-model.mjs last found (water.wet).
    // spin: spinning after a crash (car.spin), spinWay: anticlockwise if bit 7 is set (car.spin_way).
    // owed: the last frame was busy, so had no steering or tyres, and this one has both twice (car.owed).
    Object.assign(this, { x: x * 256, y: y * 256, vx: 0, vy: 0, angle: 0, colour: 2, wet: 0, spin: 0, spinWay: 0 }); // red
    this.owed = 0;
    // Sleazeburg128's driver assistance on modern (src/dial.asm, assist-model.mjs): the car's (radio.car_assist:
    // 0 none, 1 stopped for good, else anti-theft's steps, bit 6 emergency braking and bit 7 lane assist), lane
    // assist's hands on the stick (radio.hold, radio.flip), and the high byte of the forward speed if a frame has
    // run since bank 1 last looked (radio.fast; 0x80 if not).
    Object.assign(this, { assist: 0, hold: 0, flip: 0, fast: 0x80 });
    // Emergency braking's (brakes-model.mjs): the way it brakes (radio.way_on: 1 forward, 0xff backwards, 0 not)
    // and how hard (radio.brake_by), the gas that way held after it (radio.latch, radio.released, radio.tell),
    // and the forward speed's low byte and the direction car.update worked them out for (radio.speed_lo,
    // radio.look_dir).
    Object.assign(this, { wayOn: 0, brakeBy: 0, latch: 0, released: 0, tell: 0, speedLo: 0, lookDir: 0 });
  }
  get px() {
    return this.x >> 8;
  }
  get py() {
    return this.y >> 8;
  }
  /**
   * One frame with the joystick held as given (JOY bits). `traffic`, if given, is the traffic model, which the
   * car can run into (traffic-model.mjs). `busy`: the frame works out colour memory (the window's `busy` before
   * it moves): then the car neither steers nor has its tyres grip, the next frame doing both twice (owed), and a
   * spin does not turn its picture a step.
   */
  step(bits, traffic = null, busy = false) {
    bits = (bits | this.hold) ^ this.flip; // (lane assist's hands: radio.drive)
    const thr = (bits & 1 && !(bits & 2) ? 1 : 0) - (bits & 2 && !(bits & 1) ? 1 : 0);
    const turn = (bits & 8 && !(bits & 4) ? 1 : 0) - (bits & 4 && !(bits & 8) ? 1 : 0);
    const hand = !!(bits & 16);
    const inside = hits(this.px, this.py, this.angle >> 8);
    this.ground = kindAt(this.px, this.py); // (car.ground: what it is on this frame)
    let c = COS(this.angle >> 8), s = SIN[this.angle >> 8];
    let grip = null; // what the tyres hold: from the speed before turning if the car turns, as the design
    const k = this.owed ? 2 : 1; // after a busy frame, twice the turn, the settling and the tyres
    if (busy);
    else if (turn) {
      let f0 = mul(this.vx, c) + mul(this.vy, s);
      if (f0 !== 0) {
        grip = this.grip(f0, thr, hand);
        const m = Math.min(Math.abs(f0), C.TURN_SPEED);
        let rate = 2 * m + (m >> 2);
        if (hand) rate += rate >> 2;
        // Never sharper than the tyres hold (not on the handbrake): rate <= grip * 10430 / speed, by the table.
        else rate = Math.min(rate, (grip * MOST_TURN[Math.min(Math.abs(f0) >> 4, 64)]) >> 2);
        rate *= k;
        const next = (this.angle + turn * sign(f0) * rate) & 0xffff;
        this.swing(next, inside, busy);
      }
      c = COS(this.angle >> 8);
      s = SIN[this.angle >> 8];
    } else if (this.angle & 0x1fff) {
      // The wheel straight, off the eight ways: settle (car.settle).
      const f0 = mul(this.vx, c) + mul(this.vy, s);
      if (f0 !== 0) {
        grip = this.grip(f0, thr, hand);
        const m = Math.min(Math.abs(f0), C.TURN_SPEED);
        const rate = 2 * m + (m >> 2);
        const r = this.angle & 0x1fff, off = r < 0x1000 ? r : 0x2000 - r;
        if (!hand && !this.spin && rate >= C.SETTLE_SLOW && off < C.SETTLE_NEAR) {
          let d = Math.min(Math.max(off >> 4, C.SETTLE_LEAST), Math.min(rate, C.SETTLE_MOST)) * k;
          if (off <= d) d = off;
          this.angle = (this.angle + (r < 0x1000 ? -d : d)) & 0xffff;
          c = COS(this.angle >> 8);
          s = SIN[this.angle >> 8];
        }
      }
    }
    const fwd = mul(this.vx, c) + mul(this.vy, s);
    const lat = mul(this.vy, c) - mul(this.vx, s);
    // radio.engine (Sleazeburg128): the forward speed and direction for lane assist and emergency braking; a car
    // anti-theft has stopped has a throttle that does nothing, and down held while it goes forward faster than
    // BRAKING (for the tyres too). Emergency braking brakes it by brakeBy a frame against the way it goes, to
    // a stop, the throttle that way for the tyres (radio.emergency, car.drag's), or rolls it out with the
    // throttle off; after it, the gas that way does nothing until it is let go of and pressed again (latched).
    this.speedLo = fwd & 255;
    this.lookDir = (this.angle >> 8) & 255;
    this.fast = (fwd >> 8) & 255;
    let go = thr, nf = fwd, braked = false;
    if ((this.assist & 0x3f) === 1) go = fwd > C.BRAKING ? -1 : 0;
    else if (this.wayOn) {
      if (!this.brakeBy) go = 0;
      else if (!(this.wayOn & 0x80)) [go, nf, braked] = [-1, Math.max(0, fwd - this.brakeBy), true];
      else [go, nf, braked] = [1, Math.min(0, fwd + this.brakeBy), true];
    } else if (this.latch) {
      if (!thr || (thr & 255) !== this.latch) this.released = 1;
      else if (this.released) this.latch = 0;
      else [this.tell, go] = [1, 0];
    }
    const wet = this.wet;
    if (braked);
    else if (go > 0) nf += WADE.ACCEL[wet];
    else if (go < 0) nf -= fwd > C.BRAKING ? C.BRAKE : C.REVERSE;
    if (hand) nf = shrink(nf, C.HANDBRAKE);
    nf -= nf >> 7;
    if (!go) nf = shrink(nf, C.COAST);
    nf -= wet * (nf >> 5);
    if (kindAt(this.px, this.py) === C.GRASS) nf -= nf >> 6; // grass is hard going
    nf = Math.max(-WADE.BACK[wet], Math.min(WADE.TOP[wet], nf));
    const held = grip ?? this.grip(fwd, go, hand); // (car.held_grip)
    let nl = lat;
    if (busy) this.owed = 1; // the tyres wait for the next frame (car.tyres)
    else {
      for (let i = 0; i < k; i++) {
        nl = shrink(nl, held);
        nl -= nl >> 6;
      }
      this.owed = 0;
    }
    const dF = nf - fwd, dL = nl - lat;
    this.vx += mul(dF, c) - mul(dL, s);
    this.vy += mul(dF, s) + mul(dL, c);
    if (this.spin) {
      // Spinning: the tyres slow it by (grip + 4) / 8 a frame, and it turns the car by 4 * spin.
      this.spin = Math.max(0, this.spin - ((held >> 3) + ((held >> 2) & 1)));
      this.swing((this.angle + (this.spinWay & 0x80 ? -4 : 4) * this.spin) & 0xffff, inside, busy);
    }
    traffic?.nearby(this.px, this.py);
    const [ox, oy] = AXIS[(((this.angle >> 8) + 8) & 255) >> 4];
    for (const [p, v, isX] of [['x', 'vx', true], ['y', 'vy', false]]) {
      const n = this[p] + this[v];
      const nx = isX ? n >> 8 : this.px, ny = isX ? this.py : n >> 8;
      let bounce = !inside && hits(nx, ny, this.angle >> 8);
      if (!inside && !bounce && traffic) {
        // The three points' offsets along the axis moving and across it: middle, back, front.
        const along = [0, -(isX ? ox : oy), isX ? ox : oy], across = [0, -(isX ? oy : ox), isX ? oy : ox];
        const hit = traffic.bump(isX, isX ? this.px : this.py, isX ? nx : ny, isX ? this.py : this.px, along, across);
        if (hit >= 0) {
          traffic.hit(hit, this[v]);
          this.spinHit(traffic.point, isX, this[v], c, s);
          bounce = true;
        }
      }
      if (bounce) this[v] = -(this[v] >> 2) | 0;
      else {
        const pixel = n >> 8;
        this[p] = pixel < C.EDGE ? C.EDGE * 256 : pixel >= MAP_PIXELS - C.FAR ? (MAP_PIXELS - C.FAR) * 256 : n;
      }
    }
  }
  /**
   * car.way: turn to `next` if the picture stays the same, or the car is in a wall already, or it would not be in
   * one; not in a busy frame (the picture turns in the next). A turn into a wall stops a spin.
   */
  swing(next, inside, busy) {
    if (inside || direction16(next) === direction16(this.angle)) this.angle = next;
    else if (busy) return;
    else if (hits(this.px, this.py, next >> 8)) this.spin = 0;
    else this.angle = next;
  }
  /**
   * car.spin_hit: the car ran into another at velocity v along the axis moving, at `point` (0 the middle, 1 the
   * back, 2 the front). Not at the middle, it spins by the design's "Spin": by |v x across| / 2, the way the
   * push swings it (c, s: the direction this frame worked out).
   */
  spinHit(point, isX, v, c, s) {
    if (!point) return;
    const mr = isX ? mul(v, s) : mul(v, c);
    const flip = (point ^ (isX ? 0 : 3)) & 1;
    this.spinWay = flip ^ (mr < 0 ? 1 : 0) ? 0x80 : 0;
    const h = mr >> 1;
    this.spin = h >= 0 && h < 256 ? h : h < 0 && h >= -256 ? ~h & 255 : 255;
  }
}
