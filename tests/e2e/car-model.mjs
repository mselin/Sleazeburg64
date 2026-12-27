// SPDX-License-Identifier: GPL-2.0-or-later
// The player's car: how it handles, and what it runs into. This is the model of src/car.asm, with the same integer
// sums in the same order, so that the tests can hold the program to it frame by frame.
//
// Units, as the program's. A position is in 1/256 pixel, a velocity in 1/256 pixel a frame. A direction is in
// 1/65536 of a turn, and its high byte is the 256 directions the sine table knows: 0 is east and 64 south, as y
// grows downwards, so angles go clockwise on the screen.
//
// Start at Car.step, a frame of the car. It splits the velocity into a forward and a sideways part along the car,
// turns the car (steer, settle), pushes the forward part (engine, throttle), wears the sideways part down by what
// the tyres hold, which is what makes the car slide when it turns fast, and moves it an axis at a time, against
// the walls and the traffic (move). The changes to the two parts are put back into the velocity, rather than the
// velocity made again from them, so the rounding of the sines never speeds the car up or slows it down by itself.
//
// A frame that works out colour memory (`busy`) has no time for the steering and the tyres, so the next frame does
// both twice (`owed`). Flat out the screen moves every other frame, and there the car handles in steps of two.
//
// Three things that act on the car are worked out elsewhere: how wet it is (water-model.mjs), and on Sleazeburg128
// lane assist's hands on the stick (assist-model.mjs) and how hard emergency braking brakes (brakes-model.mjs).
//
// The numbers in C are per frame, at 50 frames a second, from the browser game's sports car.
//
// The forward speed: what the throttle (ACCEL), the brake, reverse and the handbrake add or take, what it loses with
// no throttle (COAST), the most either way (TOP, TOP_BACK), and BRAKING, the speed above which down is the brake and
// not reverse. GRIP is what the tyres hold sideways, less when braking and on the handbrake. Steering is fastest from
// forward speed TURN_SPEED up. The car settles onto one of the eight ways from SETTLE_NEAR, at a steering rate of
// SETTLE_SLOW or more (5 pixels a second), and turns at least SETTLE_LEAST and at most SETTLE_MOST a frame.
//
// How near the edge of the city the car's middle goes: EDGE west and north, and FAR east and south, where its sprite
// must stay off the black band under the city. WALL and GRASS are a tile's kinds (tools/assets.mjs).
import { hurt, isSlow, wallTakes } from './damage-model.mjs';
import { MAP_PIXELS, MAP_SIZE, assets } from './game.mjs';

export const C = {
  ACCEL: 18, BRAKE: 40, REVERSE: 11, HANDBRAKE: 22, COAST: 5, TOP: 1024, TOP_BACK: 410, BRAKING: 26,
  GRIP: 50, GRIP_BRAKING: 30, GRIP_HAND: 14, TURN_SPEED: 280,
  SETTLE_NEAR: 0x800, SETTLE_SLOW: 58, SETTLE_LEAST: 17, SETTLE_MOST: 104, EDGE: 8, FAR: 11, WALL: 1, GRASS: 2 };
/**
 * In the water, by thirds of the car in it (water.asm): acceleration, top speed, and top speed backwards; then the
 * same for a car on its last legs, 0.85 of the acceleration and 0.7 of the speed (damage.going).
 */
export const WADE = { ACCEL: [18, 14, 11, 7, 15, 12, 9, 6], TOP: [1024, 785, 546, 307, 717, 550, 382, 215] };
WADE.BACK = WADE.TOP.map((t) => Math.floor((t * 2) / 5));

// ---------- the sums ----------

/** The sines of the 256 directions, in 256ths. */
export const SIN = Array.from({ length: 256 }, (_, a) => Math.round(256 * Math.sin((a * Math.PI) / 128)));
const COS = (a) => SIN[(a + 64) & 255];
const mul = (v, s) => Math.trunc((v * s) / 256) | 0; // | 0: no -0
const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
/** v, nearer to 0 by k, or 0. */
const shrink = (v, k) => v - sign(v) * Math.min(Math.abs(v), k);
/** The way a car's picture points, of sixteen, for an angle. */
export const direction16 = (angle) => (((angle >> 8) + 8) >> 4) & 15;
/** The most turn for a unit of grip, by the speed in sixteenths of a pixel a frame (car.most_turn), times 4. */
export const MOST_TURN = Array.from({ length: 65 }, (_, s) => Math.min(255,
  Math.trunc((4 * 10430.378) / (16 * s + 8) + 0.5)));
/** How fast the wheel turns the car at forward speed f: faster the faster it goes, up to TURN_SPEED. */
const wheelRate = (f) => {
  const m = Math.min(Math.abs(f), C.TURN_SPEED);
  return 2 * m + (m >> 2);
};

// ---------- the ground, and the car's shape on it ----------
// To the walls a car is three boxes, 8 pixels square: round its middle, and round the points 6 pixels ahead of it
// and behind it along one of sixteen ways.

const kindAt = (x, y) => assets.tiles[1280 + assets.map[(y >> 4) * MAP_SIZE + (x >> 4)]];
export const AXIS = Array.from({ length: 16 }, (_, k) => [Math.round(6 * Math.cos((k * Math.PI) / 8)),
  Math.round(6 * Math.sin((k * Math.PI) / 8))]);
/** The car's axis, 6 pixels along it, for direction a (0-255): car.hits's. */
export const axisOf = (a) => AXIS[(((a + 8) & 255) >> 4) & 15];

/** Whether a car centred at pixel (x, y) facing direction a (0-255) touches a wall or the edge. */
export function hits(x, y, a) {
  const [ox, oy] = axisOf(a);
  return [0, -1, 1].some((t) => box(x + t * ox, y + t * oy));
}

/** Whether the box round pixel (x, y), 4 each way, touches a wall or the edge (car.box). */
export function box(x, y) {
  for (const [dx, dy] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
    const px = x + dx, py = y + dy;
    if (px < 0 || py < 0 || px >= MAP_PIXELS || py >= MAP_PIXELS) return true;
    if (kindAt(px, py) === C.WALL) return true;
  }
  return false;
}

// ---------- the car ----------

export class Car {
  /** A car at pixel (x, y), facing east, standing still, red. */
  constructor(x, y) {
    Object.assign(this, { x: x * 256, y: y * 256, vx: 0, vy: 0, angle: 0, colour: 2 });
    // wet: thirds of it in the water, as water-model.mjs last found (water.wet).
    this.wet = 0;
    this.hp = 100; // (damage-model.mjs)
    // spin: how fast it spins after a crash (car.spin); spinWay: anticlockwise if bit 7 is set (car.spin_way).
    Object.assign(this, { spin: 0, spinWay: 0 });
    // owed: the last frame was busy, so had no steering or tyres, and this one has both twice (car.owed).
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
  /** Its middle, in pixels. */
  get px() {
    return this.x >> 8;
  }
  get py() {
    return this.y >> 8;
  }

  /**
   * One frame with the joystick held as given (JOY bits). `traffic`, if given, is the traffic model, which the
   * car can run into (traffic-model.mjs). `busy`: the frame works out colour memory (the window's `busy` before
   * it moves).
   */
  step(bits, traffic = null, busy = false) {
    bits = (bits | this.hold) ^ this.flip; // (lane assist's hands: radio.drive)
    const thr = (bits & 1 && !(bits & 2) ? 1 : 0) - (bits & 2 && !(bits & 1) ? 1 : 0);
    const turn = (bits & 8 && !(bits & 4) ? 1 : 0) - (bits & 4 && !(bits & 8) ? 1 : 0);
    const hand = !!(bits & 16);
    const inside = hits(this.px, this.py, this.angle >> 8); // in a wall already: free to turn and move
    this.ground = kindAt(this.px, this.py); // (car.ground: what it is on this frame)
    const times = this.owed ? 2 : 1; // after a busy frame, twice the turn, the settling and the tyres
    // What the tyres hold: as the design has it, from the speed before turning, if the car turns.
    let held = null;
    if (!busy) held = turn ? this.steer(turn, thr, hand, inside, times) : this.settle(thr, hand, times);
    const c = COS(this.angle >> 8), s = SIN[this.angle >> 8];
    const fwd = mul(this.vx, c) + mul(this.vy, s), lat = mul(this.vy, c) - mul(this.vx, s);
    const [go, braked] = this.engine(thr, fwd);
    const newFwd = this.throttle(go, braked, hand, fwd);
    held ??= this.grip(fwd, go, hand); // (car.held_grip)
    let newLat = lat;
    if (!busy) { // else the tyres wait for the next frame (car.tyres)
      for (let i = 0; i < times; i++) {
        newLat = shrink(newLat, held);
        newLat -= newLat >> 6;
      }
    }
    this.owed = busy ? 1 : 0;
    const dF = newFwd - fwd, dL = newLat - lat;
    this.vx += mul(dF, c) - mul(dL, s);
    this.vy += mul(dF, s) + mul(dL, c);
    if (this.spin) {
      // Spinning: the tyres slow it by (grip + 4) / 8 a frame, and it turns the car by 4 * spin.
      this.spin = Math.max(0, this.spin - ((held >> 3) + ((held >> 2) & 1)));
      this.swing((this.angle + (this.spinWay & 0x80 ? -4 : 4) * this.spin) & 0xffff, inside, busy);
    }
    this.move(traffic, inside, c, s);
  }

  // ---------- turning ----------

  /** The speed forward, along the car as it points. */
  forward() {
    return mul(this.vx, COS(this.angle >> 8)) + mul(this.vy, SIN[this.angle >> 8]);
  }
  /**
   * The wheel held over, `turn` 1 right or -1 left: the car turns, the other way going backwards, and not at all
   * standing still. It never turns sharper than the tyres hold, but on the handbrake, a quarter faster: that is
   * rate <= grip * 10430 / speed, by the table. Gives back what the tyres hold, or null if it did not turn.
   */
  steer(turn, thr, hand, inside, times) {
    const f = this.forward();
    if (f === 0) return null;
    const grip = this.grip(f, thr, hand);
    let rate = wheelRate(f);
    if (hand) rate += rate >> 2;
    else rate = Math.min(rate, (grip * MOST_TURN[Math.min(Math.abs(f) >> 4, 64)]) >> 2);
    this.swing((this.angle + turn * sign(f) * rate * times) & 0xffff, inside, false);
    return grip;
  }
  /**
   * The wheel straight (car.settle): a car near one of the eight ways, but off it, and not spinning, on the
   * handbrake or crawling, turns onto it, |off| / 16 a frame within its limits. Gives back what the tyres hold, or
   * null if it is on one of the eight ways or standing still.
   */
  settle(thr, hand, times) {
    const r = this.angle & 0x1fff, off = r < 0x1000 ? r : 0x2000 - r;
    if (!r) return null;
    const f = this.forward();
    if (f === 0) return null;
    const grip = this.grip(f, thr, hand), rate = wheelRate(f);
    if (!hand && !this.spin && rate >= C.SETTLE_SLOW && off < C.SETTLE_NEAR) {
      const d = Math.min(off, Math.min(Math.max(off >> 4, C.SETTLE_LEAST), Math.min(rate, C.SETTLE_MOST)) * times);
      this.angle = (this.angle + (r < 0x1000 ? -d : d)) & 0xffff;
    }
    return grip;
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
  /** What the tyres hold sideways at forward speed f: less on the handbrake, braking, on grass, in the water. */
  grip(f, thr, hand) {
    let grip = hand ? C.GRIP_HAND : thr < 0 && f > C.BRAKING ? C.GRIP_BRAKING : C.GRIP;
    if (kindAt(this.px, this.py) === C.GRASS) grip = (grip * 9) >> 4;
    return grip - this.wet * Math.floor(grip / 6);
  }

  // ---------- the forward speed ----------

  /**
   * radio.engine (Sleazeburg128): what becomes of the throttle `thr` at forward speed `fwd`. Lane assist and
   * emergency braking read the speed and the direction from here. Gives back the throttle that counts, for the
   * tyres too, and the forward speed if emergency braking has set it, else null.
   *
   * A car anti-theft has stopped has a throttle that does nothing, and down held while it goes forward faster than
   * BRAKING. Emergency braking brakes the car by brakeBy a frame against the way it goes, to a stop, the throttle
   * that way for the tyres (radio.emergency, car.drag's), or with brakeBy 0 rolls it out with the throttle off.
   * After it, the gas that way does nothing until it is let go of and pressed again (latched).
   */
  engine(thr, fwd) {
    this.speedLo = fwd & 255;
    this.lookDir = (this.angle >> 8) & 255;
    this.fast = (fwd >> 8) & 255;
    if ((this.assist & 0x3f) === 1) return [fwd > C.BRAKING ? -1 : 0, null];
    if (this.wayOn) {
      if (!this.brakeBy) return [0, null];
      return this.wayOn & 0x80 ? [1, Math.min(0, fwd + this.brakeBy)] : [-1, Math.max(0, fwd - this.brakeBy)];
    }
    if (this.latch) {
      if (!thr || (thr & 255) !== this.latch) this.released = 1;
      else if (this.released) this.latch = 0;
      else {
        this.tell = 1;
        return [0, null];
      }
    }
    return [thr, null];
  }
  /**
   * The forward speed after the throttle `go` (or `braked`, what emergency braking made it), the handbrake, the
   * drag, 1/128 of it a frame, coasting, and what the water and the grass take.
   */
  throttle(go, braked, hand, fwd) {
    const wet = this.wet, going = wet + (isSlow(this) ? 4 : 0);
    let f = braked ?? fwd;
    if (braked === null && go > 0) f += WADE.ACCEL[going];
    else if (braked === null && go < 0) f -= fwd > C.BRAKING ? C.BRAKE : C.REVERSE;
    if (hand) f = shrink(f, C.HANDBRAKE);
    f -= f >> 7;
    if (!go) f = shrink(f, C.COAST);
    f -= wet * (f >> 5);
    if (this.ground === C.GRASS) f -= f >> 6; // grass is hard going
    return Math.max(-WADE.BACK[going], Math.min(WADE.TOP[going], f));
  }

  // ---------- moving, and what is in the way ----------

  /**
   * Move an axis at a time, so that the car slides along a wall. An axis that would put it into a wall, or into a
   * car, bounces back at a quarter of the speed. A car hit hard goes off ahead of it, and it goes on at a quarter:
   * the design's push leaves a sports car 1 - 1.3 * m / (0.85 + m) of its speed after a car of mass m, 0.30 for an
   * ordinary one. In a wall already, nothing stops it. `c`, `s`: the direction this frame worked out, for a crash's
   * spin.
   */
  move(traffic, inside, c, s) {
    traffic?.nearby(this.px, this.py);
    for (const [p, v, isX] of [['x', 'vx', true], ['y', 'vy', false]]) {
      const n = this[p] + this[v], pixel = n >> 8;
      const intoWall = !inside && hits(isX ? pixel : this.px, isX ? this.py : pixel, this.angle >> 8);
      if (intoWall && hurt(this, wallTakes(this[v]))) this.onFire?.();
      const crash = !intoWall && !inside && traffic && this.crash(traffic, isX, pixel, c, s);
      if (crash === 'hard') this[v] >>= 2;
      else if (intoWall || crash) {
        this[v] = -(this[v] >> 2) | 0;
      } else this[p] = pixel < C.EDGE ? C.EDGE * 256 : pixel >= MAP_PIXELS - C.FAR ? (MAP_PIXELS - C.FAR) * 256 : n;
    }
  }
  /**
   * Whether moving to `pixel` on an axis (x if `isX`) runs into a car of `traffic`, 'hard' or 'soft' if so: then what
   * it does to both, but for this car's speed.
   */
  crash(traffic, isX, pixel, c, s) {
    const [ox, oy] = axisOf(this.angle >> 8);
    // The three points' offsets along the axis moving and across it: middle, back, front.
    const along = [0, -(isX ? ox : oy), isX ? ox : oy], across = [0, -(isX ? oy : ox), isX ? oy : ox];
    const from = isX ? this.px : this.py, other = isX ? this.py : this.px;
    const hit = traffic.bump(isX, from, pixel, other, along, across);
    if (hit < 0) return false;
    const v = isX ? this.vx : this.vy;
    const hard = traffic.hit(hit, v, isX, this);
    this.spinHit(traffic.point, isX, v, c, s, hard);
    return hard ? 'hard' : 'soft';
  }
  /**
   * car.spin_hit: the car ran into another at velocity v along the axis moving, at `point` (0 the middle, 1 the
   * back, 2 the front). Not at the middle, it spins by the design's "Spin": by |v x across| / 2, the way the
   * push swings it (c, s: the direction this frame worked out). A hard hit takes 3/4 of v off it against a bounce's
   * 5/4, so it spins by / 4.
   */
  spinHit(point, isX, v, c, s, hard) {
    if (!point) return;
    const mr = isX ? mul(v, s) : mul(v, c);
    const flip = (point ^ (isX ? 0 : 3)) & 1;
    this.spinWay = flip ^ (mr < 0 ? 1 : 0) ? 0x80 : 0;
    const h = mr >> (hard ? 2 : 1);
    this.spin = h >= 0 && h < 256 ? h : h < 0 && h >= -256 ? ~h & 255 : 255;
  }
}
